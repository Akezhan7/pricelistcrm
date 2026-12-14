const sequelize = require('../config/database');
const { Op } = require('sequelize');
const { assertOrderSupplierApproval } = require('../services/supplierOrderApprovalService');
const { assertOrderHasSupplier } = require('../services/orderSupplierPolicyService');
const { assertOrderWorkflowOpen, DEBT_STATUSES } = require('../services/orderStatusPolicyService');
const { currentWorkday, workdayFilters, orderAmountDue, canRecordCollectionPayment } = require('../services/collectorWorkdayService');
const {
  CollectorTask, Order, OrderItem, OrderStatusHistory, Product, ProductVariation,
  Supplier, User, Market, Sector, Row,
} = require('../models');

const collectionOrder = {
  model: Order,
  as: 'order',
  required: true,
  where: { isActive: true, status: { [Op.ne]: 'Отменена' } },
};

const taskIncludes = [
  {
    ...collectionOrder,
    attributes: ['id', 'orderNumber', 'deliveryLocation', 'status', 'type', 'totalAmount', 'paidAmount', 'settlementType', 'paymentStatus'],
    include: [
      {
        model: Supplier,
        as: 'supplier',
        attributes: ['id', 'name', 'address', 'phone', 'whatsapp', 'sector', 'row', 'container'],
        include: [
          { model: Market, as: 'market', attributes: ['name'] },
          { model: Sector, as: 'sectorInfo', attributes: ['name'] },
          { model: Row, as: 'rowInfo', attributes: ['name'] },
        ],
      },
      {
        model: OrderItem,
        as: 'items',
        separate: true,
        order: [['id', 'ASC']],
        attributes: ['id', 'productId', 'quantity'],
        include: [
          { model: Product, as: 'product', attributes: ['id', 'name', 'internalName', 'article', 'image'] },
          { model: ProductVariation, as: 'variation', attributes: ['id', 'name', 'value', 'sku'] },
        ],
      },
    ],
  },
  { model: User, as: 'collector', attributes: ['id', 'name'] },
];

function taskScope(user) {
  return user.role === 'collector' ? { assignedTo: user.id } : {};
}

function toCollectionTask(task) {
  const data = task.toJSON();
  const { totalAmount, paidAmount, ...order } = data.order;
  const amountDue = orderAmountDue({ ...order, totalAmount, paidAmount });
  return { ...data, order: { ...order, amountDue, canRecordPayment: canRecordCollectionPayment(order) } };
}

const getMyTasks = async (req, res) => {
  try {
    const today = currentWorkday();
    const { day = today, bucket, status, all, page = 1, limit = 20 } = req.query;
    const { withinDay, activeWindow } = workdayFilters(day, today);
    const scope = taskScope(req.user);
    const active = {
      ...scope,
      status: { [Op.in]: ['pending', 'in_progress'] },
      createdAt: activeWindow,
      '$order.status$': { [Op.notIn]: DEBT_STATUSES },
    };
    const completed = {
      ...scope,
      status: 'completed',
      collectedAt: withinDay,
    };
    let where;
    if (status === 'completed' || bucket === 'completed') {
      where = completed;
    } else if (status || bucket === 'active') {
      where = status ? { ...active, status } : active;
    } else {
      where = { [Op.or]: [active, completed] };
    }

    const taskQuery = {
      where,
      include: taskIncludes,
      order: where === completed
        ? [['collectedAt', 'DESC'], ['id', 'DESC']]
        : [['createdAt', 'ASC'], ['id', 'ASC']],
    };
    const tasks = all === 'true'
      ? CollectorTask.findAll(taskQuery).then((rows) => ({ rows }))
      : CollectorTask.findAndCountAll({
          ...taskQuery,
          distinct: true,
          limit: Number(limit),
          offset: (page - 1) * limit,
        });

    const [{ count, rows }, pending, inProgress, completedCount] = await Promise.all([
      tasks,
      CollectorTask.count({ where: { ...active, status: 'pending' }, include: [collectionOrder] }),
      CollectorTask.count({ where: { ...active, status: 'in_progress' }, include: [collectionOrder] }),
      CollectorTask.count({ where: completed, include: [collectionOrder] }),
    ]);
    res.json({
      success: true,
      data: {
        tasks: rows.map(toCollectionTask),
        ...(count !== undefined && {
          pagination: { total: count, page: Number(page), pages: Math.ceil(count / limit), limit: Number(limit) },
        }),
        stats: { pending, inProgress, completed: completedCount },
      },
    });
  } catch (error) {
    console.error('Ошибка получения заданий сборщика:', error);
    res.status(500).json({ success: false, message: 'Ошибка получения заданий сборщика' });
  }
};

const getTaskById = async (req, res) => {
  try {
    const task = await CollectorTask.findOne({
      where: { ...taskScope(req.user), id: req.params.id },
      include: taskIncludes,
    });
    if (!task) return res.status(404).json({ success: false, message: 'Задание не найдено' });
    res.json({ success: true, data: { task: toCollectionTask(task) } });
  } catch (error) {
    console.error('Ошибка получения задания:', error);
    res.status(500).json({ success: false, message: 'Ошибка получения задания' });
  }
};

const reportDiscrepancy = async (req, res) => {
  try {
    await sequelize.transaction(async (transaction) => {
      const task = await CollectorTask.findOne({
        where: { id: req.params.id, assignedTo: req.user.id }, transaction,
      });
      const order = task && await Order.findByPk(task.orderId, { transaction, lock: true });
      if (!order?.isActive) throw Object.assign(new Error('Задание не найдено'), { statusCode: 404 });
      assertOrderWorkflowOpen(order);
      await OrderStatusHistory.create({
        orderId: order.id,
        oldStatus: order.status,
        newStatus: order.status,
        changedBy: req.user.id,
        comment: `Расхождение при сборе. ${req.body.comment}`,
      }, { transaction });
    });
    res.status(201).json({ success: true });
  } catch (error) {
    if (!error.statusCode) console.error('Ошибка записи расхождения:', error);
    res.status(error.statusCode || 500).json({
      success: false, message: error.statusCode ? error.message : 'Ошибка записи расхождения',
    });
  }
};

async function changeCollectorTask(req, complete) {
  const taskRef = await CollectorTask.findOne({ where: { id: req.params.id, assignedTo: req.user.id } });
  if (!taskRef) throw Object.assign(new Error('Задание не найдено'), { statusCode: 404 });
  return sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(taskRef.orderId, { transaction, lock: true });
    if (!order || !order.isActive) throw Object.assign(new Error('Заявка не найдена'), { statusCode: 404 });
    await assertOrderSupplierApproval({ order, transaction });
    assertOrderHasSupplier(order);
    assertOrderWorkflowOpen(order);
    const task = await CollectorTask.findOne({ where: { id: taskRef.id, assignedTo: req.user.id }, transaction, lock: true });
    if (!task || (complete ? task.status === 'completed' : task.status !== 'pending')) {
      throw Object.assign(new Error(complete ? 'Задание уже завершено' : 'Задание уже начато или завершено'), { statusCode: 400 });
    }
    if (order.status !== 'В сборе') {
      throw Object.assign(new Error('Заявка больше не находится в сборе'), { statusCode: 409 });
    }
    await task.update(complete ? {
      status: 'completed', isCollected: true, collectedAt: new Date(), notes: req.body.notes || task.notes,
    } : { status: 'in_progress' }, { transaction });
    if (complete) {
      await order.update({ status: 'Забрана' }, { transaction });
      await OrderStatusHistory.create({
        orderId: order.id, oldStatus: 'В сборе', newStatus: 'Забрана', changedBy: req.user.id,
        comment: req.body.notes || 'Товар забран у поставщика',
      }, { transaction });
    }
    return task;
  });
}

const startTask = async (req, res) => {
  try {
    res.json({ success: true, message: 'Задание начато', data: { task: await changeCollectorTask(req, false) } });
  } catch (error) {
    if (!error.statusCode) console.error('Ошибка начала выполнения задания:', error);
    res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Ошибка начала выполнения задания' });
  }
};

const completeTask = async (req, res) => {
  try {
    res.json({ success: true, message: 'Задание успешно завершено', data: { task: await changeCollectorTask(req, true) } });
  } catch (error) {
    if (!error.statusCode) console.error('Ошибка завершения задания:', error);
    res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Ошибка завершения задания' });
  }
};

/** Добавить заметку сборщика. */
const addNotes = async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    if (!notes) {
      return res.status(400).json({
        success: false,
        message: 'Необходимо указать текст заметки',
      });
    }

    const task = await CollectorTask.findOne({
      where: {
        id,
        assignedTo: req.user.id,
      },
    });

    if (!task) {
      return res.status(404).json({
        success: false,
        message: 'Задание не найдено',
      });
    }

    await task.update({
      notes: notes,
    });

    res.json({
      success: true,
      message: 'Заметка успешно добавлена',
      data: { task },
    });
  } catch (error) {
    console.error('Ошибка добавления заметки:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка добавления заметки',
      error: error.message,
    });
  }
};

/**
 * Получить статистику по заданиям за период
 * GET /api/collector/stats
 */
const getCollectorStats = async (req, res) => {
  try {
    const { dateFrom, dateTo } = req.query;

    const whereClause = {
      assignedTo: req.user.id,
    };

    if (dateFrom || dateTo) {
      whereClause.createdAt = {};
      if (dateFrom) {
        whereClause.createdAt[Op.gte] = new Date(dateFrom);
      }
      if (dateTo) {
        whereClause.createdAt[Op.lte] = new Date(dateTo);
      }
    }

    const stats = {
      total: await CollectorTask.count({ where: whereClause }),
      pending: await CollectorTask.count({
        where: { ...whereClause, status: 'pending' },
      }),
      in_progress: await CollectorTask.count({
        where: { ...whereClause, status: 'in_progress' },
      }),
      completed: await CollectorTask.count({
        where: { ...whereClause, status: 'completed' },
      }),
      collected: await CollectorTask.count({
        where: { ...whereClause, isCollected: true },
      }),
    };

    // Получаем последние завершённые задания
    const recentCompletedTasks = await CollectorTask.findAll({
      where: { ...whereClause, status: 'completed' },
      include: [
        {
          model: Order,
          as: 'order',
          attributes: ['id', 'orderNumber', 'deliveryLocation'],
        },
      ],
      limit: 5,
      order: [['collectedAt', 'DESC']],
    });

    res.json({
      success: true,
      data: {
        stats,
        recentCompletedTasks,
      },
    });
  } catch (error) {
    console.error('Ошибка получения статистики:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка получения статистики',
      error: error.message,
    });
  }
};

module.exports = {
  getMyTasks,
  getTaskById,
  reportDiscrepancy,
  startTask,
  completeTask,
  addNotes,
  getCollectorStats,
};
