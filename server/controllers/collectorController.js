const sequelize = require('../config/database');
const { assertOrderSupplierApproval } = require('../services/supplierOrderApprovalService');
const { CollectorTask, Order, OrderItem, Product, ProductVariation, Supplier, User } = require('../models');
const { Op } = require('sequelize');
const { assertOrderHasSupplier } = require('../services/orderSupplierPolicyService');
const { assertOrderWorkflowOpen } = require('../services/orderStatusPolicyService');

/**
 * Получить список заданий для текущего сборщика
 * GET /api/collector/tasks
 */
const getMyTasks = async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    const whereClause = {
      assignedTo: req.user.id,
    };

    if (status) {
      whereClause.status = status;
    }

    const { count, rows: tasks } = await CollectorTask.findAndCountAll({
      where: whereClause,
      include: [
        {
          model: Order,
          as: 'order',
          attributes: ['id', 'orderNumber', 'deliveryLocation', 'expectedDeliveryDate', 'status'],
          include: [
            {
              model: Supplier,
              as: 'supplier',
              attributes: ['id', 'name', 'address', 'phone', 'whatsapp'],
            },
            {
              model: OrderItem,
              as: 'items',
              include: [
                {
                  model: Product,
                  as: 'product',
                  attributes: ['id', 'name', 'internalName', 'article'],
                },
                { model: ProductVariation, as: 'variation', attributes: ['id', 'name', 'value', 'sku'] },
              ],
            },
          ],
        },
      ],
      limit: parseInt(limit),
      offset,
      order: [
        ['status', 'ASC'], // pending первыми
        ['createdAt', 'ASC'], // старые первыми
      ],
    });

    // Добавляем краткую статистику
    const stats = {
      pending: await CollectorTask.count({
        where: { assignedTo: req.user.id, status: 'pending' },
      }),
      in_progress: await CollectorTask.count({
        where: { assignedTo: req.user.id, status: 'in_progress' },
      }),
      completed: await CollectorTask.count({
        where: { assignedTo: req.user.id, status: 'completed' },
      }),
    };

    res.json({
      success: true,
      data: {
        tasks,
        pagination: {
          total: count,
          page: parseInt(page),
          pages: Math.ceil(count / parseInt(limit)),
          limit: parseInt(limit),
        },
        stats,
      },
    });
  } catch (error) {
    console.error('Ошибка получения заданий сборщика:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка получения заданий сборщика',
      error: error.message,
    });
  }
};

/**
 * Получить детальную информацию о задании
 * GET /api/collector/tasks/:id
 */
const getTaskById = async (req, res) => {
  try {
    const { id } = req.params;

    const task = await CollectorTask.findOne({
      where: {
        id,
        assignedTo: req.user.id, // Только свои задания
      },
      include: [
        {
          model: Order,
          as: 'order',
          include: [
            {
              model: Supplier,
              as: 'supplier',
              attributes: ['id', 'name', 'address', 'phone', 'whatsapp', 'sectorId', 'rowId'],
            },
            {
              model: OrderItem,
              as: 'items',
              include: [
                {
                  model: Product,
                  as: 'product',
                  attributes: ['id', 'name', 'internalName', 'article', 'image'],
                },
                { model: ProductVariation, as: 'variation', attributes: ['id', 'name', 'value', 'sku'] },
              ],
            },
          ],
        },
        {
          model: User,
          as: 'collector',
          attributes: ['id', 'name', 'email'],
        },
      ],
    });

    if (!task) {
      return res.status(404).json({
        success: false,
        message: 'Задание не найдено',
      });
    }

    res.json({
      success: true,
      data: { task },
    });
  } catch (error) {
    console.error('Ошибка получения задания:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка получения задания',
      error: error.message,
    });
  }
};

/**
 * Начать выполнение задания
 * PUT /api/collector/tasks/:id/start
 */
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
    await task.update(complete ? {
      status: 'completed', isCollected: true, collectedAt: new Date(), notes: req.body.notes || task.notes,
    } : { status: 'in_progress' }, { transaction });
    if (complete) await order.update({ status: 'Забрана' }, { transaction });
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
  startTask,
  completeTask,
  addNotes,
  getCollectorStats,
};
