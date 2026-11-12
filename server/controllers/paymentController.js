const { lockAndCheckOrder } = require('../services/supplierOrderApprovalService');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { Payment, Order, Supplier, User, SupplierBalanceAdjustment } = require('../models');
const { DEBT_STATUSES } = require('../services/orderStatusPolicyService');
const {
  buildBalanceAdjustmentPlan,
  calculateSupplierBalance,
} = require('../services/orderSettlementService');
const { removeUploadedFile } = require('../middleware/upload');

/**
 * Автоматический расчет статуса оплаты на основе сумм
 * @param {Object} order - объект заявки
 * @returns {string} - статус оплаты
 */
const calculatePaymentStatus = (order) => {
  const totalAmount = parseFloat(order.totalAmount);
  const paidAmount = parseFloat(order.paidAmount);

  if (paidAmount <= 0) {
    return 'Не оплачено';
  } else if (paidAmount >= totalAmount) {
    return 'Оплачено';
  } else {
    return 'Частично оплачено';
  }
};

/**
 * Пересчет задолженности поставщика
 * @param {number} supplierId - ID поставщика
 * @returns {Promise<number>} - общая задолженность
 */
const recalculateSupplierDebt = async (supplierId, options = {}) => {
  if (!supplierId) return 0;

  const [orders, payments, adjustments] = await Promise.all([
    Order.findAll({
      where: {
        supplierId,
        isActive: true,
        status: { [Op.in]: DEBT_STATUSES },
      },
      attributes: ['type', 'status', 'totalAmount', 'isActive'],
      transaction: options.transaction,
    }),
    Payment.findAll({
      where: { supplierId },
      attributes: ['amount'],
      transaction: options.transaction,
    }),
    SupplierBalanceAdjustment.findAll({
      where: { supplierId },
      attributes: ['amount'],
      transaction: options.transaction,
    }),
  ]);

  const totalDebt = calculateSupplierBalance({ orders, payments, adjustments });

  // Обновляем поле debt в таблице поставщиков
  await Supplier.update(
    { debt: totalDebt.toFixed(2) },
    { where: { id: supplierId }, transaction: options.transaction }
  );

  return totalDebt;
};

/**
 * Получить список всех платежей с фильтрацией
 * GET /api/payments
 */
const getPayments = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      supplierId,
      dateFrom,
      dateTo,
      paymentMethod
    } = req.query;

    // Построение условий фильтрации
    const where = {};

    if (supplierId) {
      where.supplierId = parseInt(supplierId);
    }

    if (paymentMethod) {
      where.paymentMethod = paymentMethod;
    }

    // Фильтрация по датам
    if (dateFrom || dateTo) {
      where.paymentDate = {};
      if (dateFrom) {
        where.paymentDate[Op.gte] = new Date(dateFrom);
      }
      if (dateTo) {
        where.paymentDate[Op.lte] = new Date(dateTo);
      }
    }

    // Пагинация
    const offset = (parseInt(page) - 1) * parseInt(limit);

    // Получение платежей
    const { count, rows: payments } = await Payment.findAndCountAll({
      where,
      limit: parseInt(limit),
      offset,
      order: [['paymentDate', 'DESC']],
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'name', 'phone']
        },
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'email']
        }
      ]
    });

    res.json({
      success: true,
      data: {
        payments,
        pagination: {
          total: count,
          page: parseInt(page),
          pages: Math.ceil(count / parseInt(limit)),
          limit: parseInt(limit)
        }
      }
    });

  } catch (error) {
    console.error('Ошибка получения списка платежей:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка получения списка платежей',
      error: error.message
    });
  }
};

/**
 * Получить платежи по конкретному поставщику
 * GET /api/payments/supplier/:supplierId
 */
const getPaymentsBySupplier = async (req, res) => {
  try {
    const { supplierId } = req.params;

    // Проверка существования поставщика
    const supplier = await Supplier.findByPk(supplierId);
    if (!supplier) {
      return res.status(404).json({
        success: false,
        message: 'Поставщик не найден'
      });
    }

    // Получение платежей
    const payments = await Payment.findAll({
      where: { supplierId },
      order: [['paymentDate', 'DESC']],
      include: [
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name']
        }
      ]
    });

    const balanceAdjustments = await SupplierBalanceAdjustment.findAll({
      where: { supplierId },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }],
    });

    // Получение неоплаченных и частично оплаченных заявок
    const unpaidOrders = await Order.findAll({
      where: {
        supplierId,
        isActive: true,
        type: 'purchase',
        paymentStatus: {
          [Op.in]: ['Не оплачено', 'Частично оплачено']
        },
        status: { [Op.in]: DEBT_STATUSES },
      },
      attributes: ['id', 'orderNumber', 'totalAmount', 'paidAmount', 'paymentStatus', 'createdAt'],
      order: [['createdAt', 'DESC']]
    });

    // Расчет статистики
    const totalPaid = payments.reduce((sum, payment) => sum + parseFloat(payment.amount), 0);
    const balance = Number(supplier.debt) || 0;

    res.json({
      success: true,
      data: {
        supplier,
        payments,
        unpaidOrders,
        balanceAdjustments,
        stats: {
          totalPaid: totalPaid.toFixed(2),
          balance: balance.toFixed(2),
          totalDebt: Math.max(balance, 0).toFixed(2),
          supplierAdvance: Math.max(-balance, 0).toFixed(2),
          paymentsCount: payments.length,
          unpaidOrdersCount: unpaidOrders.length
        }
      }
    });

  } catch (error) {
    console.error('Ошибка получения платежей поставщика:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка получения платежей поставщика',
      error: error.message
    });
  }
};

/**
 * Создать новый платеж
 * POST /api/payments
 */
const createPayment = async (req, res) => {
  const transaction = await sequelize.transaction();
  let transactionFinished = false;

  try {
    let { supplierId, amount, paymentDate, paymentMethod, comment, orderIds } = req.body;

    // При multipart/form-data из FormData orderIds может прийти как строка JSON
    if (typeof orderIds === 'string') {
      try {
        orderIds = JSON.parse(orderIds);
      } catch (e) {
        orderIds = [];
      }
    }

    // Чек (файл) сохраняется опционально multer-ом в req.file
    const receiptUrl = req.file ? `/uploads/${req.file.filename}` : null;

    // Валидация входных данных
    if (!supplierId || !amount) {
      await transaction.rollback();
      transactionFinished = true;
      removeUploadedFile(req.file);
      return res.status(400).json({
        success: false,
        message: 'Необходимо указать поставщика и сумму платежа',
        errors: [
          !supplierId && { field: 'supplierId', message: 'Поставщик обязателен' },
          !amount && { field: 'amount', message: 'Сумма обязательна' }
        ].filter(Boolean)
      });
    }

    // Проверка существования поставщика
    const supplier = await Supplier.findByPk(supplierId);
    if (!supplier) {
      await transaction.rollback();
      transactionFinished = true;
      removeUploadedFile(req.file);
      return res.status(404).json({
        success: false,
        message: 'Поставщик не найден'
      });
    }

    const paymentAmount = parseFloat(amount);
    if (paymentAmount <= 0) {
      await transaction.rollback();
      transactionFinished = true;
      removeUploadedFile(req.file);
      return res.status(400).json({
        success: false,
        message: 'Сумма платежа должна быть больше нуля'
      });
    }

    // Проверка заказов, если они указаны
    let validOrderIds = [];
    if (orderIds && orderIds.length > 0) {
      const orders = await Order.findAll({
        where: {
          id: { [Op.in]: orderIds },
          supplierId,
          isActive: true
        },
        order: [['id', 'ASC']], transaction, lock: true,
      });

      if (orders.length !== orderIds.length) {
        await transaction.rollback();
        transactionFinished = true;
        removeUploadedFile(req.file);
        return res.status(400).json({
          success: false,
          message: 'Один или несколько заказов не найдены или не принадлежат указанному поставщику'
        });
      }

      for (const order of orders) await lockAndCheckOrder(order, transaction, 'payment');
      validOrderIds = orders.map(order => order.id);
    }

    // Создание платежа
    const payment = await Payment.create({
      supplierId,
      amount: paymentAmount.toFixed(2),
      paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
      paymentMethod: paymentMethod || 'Наличные',
      comment: comment || null,
      createdBy: req.user.id,
      relatedOrderIds: validOrderIds,
      receiptUrl
    }, { transaction });

    // Если указаны конкретные заказы, распределяем платеж по ним
    if (validOrderIds.length > 0) {
      const orders = await Order.findAll({
        where: { id: { [Op.in]: validOrderIds } },
        order: [['id', 'ASC']], transaction, lock: true
      });

      let remainingAmount = paymentAmount;

      for (const order of orders) {
        if (remainingAmount <= 0) break;

        const orderTotal = parseFloat(order.totalAmount);
        const orderPaid = parseFloat(order.paidAmount);
        const orderRemaining = orderTotal - orderPaid;

        if (orderRemaining > 0) {
          const paymentForOrder = Math.min(remainingAmount, orderRemaining);
          
          order.paidAmount = (orderPaid + paymentForOrder).toFixed(2);
          order.paymentStatus = calculatePaymentStatus(order);
          
          await order.save({ transaction });
          
          remainingAmount -= paymentForOrder;
        }
      }
    } else {
      // Если заказы не указаны, автоматически распределяем по неоплаченным заказам
      const unpaidOrders = await Order.findAll({
        where: {
          supplierId,
          isActive: true,
          paymentStatus: { [Op.in]: ['Не оплачено', 'Частично оплачено'] },
        },
        order: [['createdAt', 'ASC']], // Сначала старые заказы
        transaction
      });

      let remainingAmount = paymentAmount;
      const processedOrderIds = [];

      for (const order of unpaidOrders) {
        try { await lockAndCheckOrder(order, transaction, 'payment'); }
        catch (error) { if (error.code === 'SUPPLIER_APPROVAL_REQUIRED') continue; throw error; }
        if (remainingAmount <= 0) break;

        const orderTotal = parseFloat(order.totalAmount);
        const orderPaid = parseFloat(order.paidAmount);
        const orderRemaining = orderTotal - orderPaid;

        if (orderRemaining > 0) {
          const paymentForOrder = Math.min(remainingAmount, orderRemaining);
          
          order.paidAmount = (orderPaid + paymentForOrder).toFixed(2);
          order.paymentStatus = calculatePaymentStatus(order);
          
          await order.save({ transaction });
          
          remainingAmount -= paymentForOrder;
          processedOrderIds.push(order.id);
        }
      }

      // Обновляем relatedOrderIds в платеже
      payment.relatedOrderIds = processedOrderIds;
      await payment.save({ transaction });
    }

    // Пересчет задолженности поставщика
    await recalculateSupplierDebt(supplierId, { transaction });
    const createdPayment = await Payment.findByPk(payment.id, {
      transaction,
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'name', 'debt']
        },
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name']
        }
      ]
    });
    await transaction.commit();
    transactionFinished = true;

    res.status(201).json({
      success: true,
      data: createdPayment,
      message: 'Платеж успешно зарегистрирован'
    });

  } catch (error) {
    if (!transactionFinished) {
      removeUploadedFile(req.file);
      await transaction.rollback();
    }
    console.error('Ошибка создания платежа:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Ошибка создания платежа',
      error: error.message
    });
  }
};

/**
 * Получить информацию о конкретном платеже
 * GET /api/payments/:id
 */
const getPaymentById = async (req, res) => {
  try {
    const { id } = req.params;

    const payment = await Payment.findByPk(id, {
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'name', 'phone', 'whatsapp']
        },
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'email']
        }
      ]
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: 'Платеж не найден'
      });
    }

    // Получение связанных заказов
    let relatedOrders = [];
    if (payment.relatedOrderIds && payment.relatedOrderIds.length > 0) {
      relatedOrders = await Order.findAll({
        where: { id: { [Op.in]: payment.relatedOrderIds } },
        attributes: ['id', 'orderNumber', 'totalAmount', 'paidAmount', 'paymentStatus']
      });
    }

    res.json({
      success: true,
      data: {
        payment,
        relatedOrders
      }
    });

  } catch (error) {
    console.error('Ошибка получения платежа:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка получения платежа',
      error: error.message
    });
  }
};

/**
 * Обновить платеж
 * PUT /api/payments/:id
 * Доступ: admin, accountant
 */
const updatePayment = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { id } = req.params;
    const { amount, paymentDate, paymentMethod, comment } = req.body;

    // Найти платеж
    const payment = await Payment.findByPk(id, { transaction });
    if (!payment) {
      await transaction.rollback();
      return res.status(404).json({
        success: false,
        message: 'Платеж не найден'
      });
    }

    const oldAmount = parseFloat(payment.amount);

    // Обновление полей
    if (amount !== undefined) {
      const newAmount = parseFloat(amount);
      if (newAmount <= 0) {
        await transaction.rollback();
        return res.status(400).json({
          success: false,
          message: 'Сумма платежа должна быть больше нуля'
        });
      }
      payment.amount = newAmount.toFixed(2);
    }

    if (paymentDate !== undefined) {
      payment.paymentDate = new Date(paymentDate);
    }

    if (paymentMethod !== undefined) {
      payment.paymentMethod = paymentMethod;
    }

    if (comment !== undefined) {
      payment.comment = comment;
    }

    await payment.save({ transaction });

    // Если сумма изменилась, нужно пересчитать оплаты заказов
    if (amount !== undefined && oldAmount !== parseFloat(payment.amount)) {
      const supplierId = payment.supplierId;
      
      // Сброс оплат для всех заказов поставщика
      await Order.findAll({ where: { supplierId: payment.supplierId }, order: [['id', 'ASC']], transaction, lock: true });
      await Order.update(
        { paidAmount: 0, paymentStatus: 'Не оплачено' },
        { 
          where: { supplierId, isActive: true },
          transaction 
        }
      );

      // Пересчет всех платежей для этого поставщика
      const allPayments = await Payment.findAll({
        where: { supplierId },
        order: [['paymentDate', 'ASC']],
        transaction
      });

      for (const pmt of allPayments) {
        // Логика аналогична createPayment - автоматическое распределение
        const unpaidOrders = await Order.findAll({
          where: {
            supplierId,
            isActive: true,
            paymentStatus: { [Op.in]: ['Не оплачено', 'Частично оплачено'] },
          },
          order: [['createdAt', 'ASC']],
          transaction
        });

        let remainingAmount = parseFloat(pmt.amount);
        const processedOrderIds = [];

        for (const order of unpaidOrders) {
          try { await lockAndCheckOrder(order, transaction, 'payment'); }
          catch (error) { if (error.code === 'SUPPLIER_APPROVAL_REQUIRED') continue; throw error; }
          if (remainingAmount <= 0) break;

          const orderTotal = parseFloat(order.totalAmount);
          const orderPaid = parseFloat(order.paidAmount);
          const orderRemaining = orderTotal - orderPaid;

          if (orderRemaining > 0) {
            const paymentForOrder = Math.min(remainingAmount, orderRemaining);
            
            order.paidAmount = (orderPaid + paymentForOrder).toFixed(2);
            order.paymentStatus = calculatePaymentStatus(order);
            
            await order.save({ transaction });
            
            remainingAmount -= paymentForOrder;
            processedOrderIds.push(order.id);
          }
        }

        // Обновляем relatedOrderIds
        pmt.relatedOrderIds = processedOrderIds;
        await pmt.save({ transaction });
      }

      // Пересчет задолженности
      await recalculateSupplierDebt(supplierId, { transaction });
    }

    await transaction.commit();

    // Получение обновленного платежа
    const updatedPayment = await Payment.findByPk(payment.id, {
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'name', 'debt']
        },
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name']
        }
      ]
    });

    res.json({
      success: true,
      data: updatedPayment,
      message: 'Платеж успешно обновлен'
    });

  } catch (error) {
    await transaction.rollback();
    console.error('Ошибка обновления платежа:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Ошибка обновления платежа',
      error: error.message
    });
  }
};

/**
 * Удалить платеж
 * DELETE /api/payments/:id
 * Доступ: admin
 */
const deletePayment = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { id } = req.params;

    const payment = await Payment.findByPk(id, { transaction });
    if (!payment) {
      await transaction.rollback();
      return res.status(404).json({
        success: false,
        message: 'Платеж не найден'
      });
    }

    const supplierId = payment.supplierId;

    // Удаление платежа
    await payment.destroy({ transaction });

    // Пересчет оплат для всех заказов поставщика после удаления платежа
    await Order.findAll({ where: { supplierId: payment.supplierId }, order: [['id', 'ASC']], transaction, lock: true });
    await Order.update(
      { paidAmount: 0, paymentStatus: 'Не оплачено' },
      { 
        where: { supplierId, isActive: true },
        transaction 
      }
    );

    // Пересчет всех оставшихся платежей
    const remainingPayments = await Payment.findAll({
      where: { supplierId },
      order: [['paymentDate', 'ASC']],
      transaction
    });

    for (const pmt of remainingPayments) {
      const unpaidOrders = await Order.findAll({
        where: {
          supplierId,
          isActive: true,
          paymentStatus: { [Op.in]: ['Не оплачено', 'Частично оплачено'] },
        },
        order: [['createdAt', 'ASC']],
        transaction
      });

      let remainingAmount = parseFloat(pmt.amount);
      const processedOrderIds = [];

      for (const order of unpaidOrders) {
        try { await lockAndCheckOrder(order, transaction, 'payment'); }
        catch (error) { if (error.code === 'SUPPLIER_APPROVAL_REQUIRED') continue; throw error; }
        if (remainingAmount <= 0) break;

        const orderTotal = parseFloat(order.totalAmount);
        const orderPaid = parseFloat(order.paidAmount);
        const orderRemaining = orderTotal - orderPaid;

        if (orderRemaining > 0) {
          const paymentForOrder = Math.min(remainingAmount, orderRemaining);
          
          order.paidAmount = (orderPaid + paymentForOrder).toFixed(2);
          order.paymentStatus = calculatePaymentStatus(order);
          
          await order.save({ transaction });
          
          remainingAmount -= paymentForOrder;
          processedOrderIds.push(order.id);
        }
      }

      pmt.relatedOrderIds = processedOrderIds;
      await pmt.save({ transaction });
    }

    // Пересчет задолженности
    await recalculateSupplierDebt(supplierId, { transaction });

    await transaction.commit();

    res.json({
      success: true,
      message: 'Платеж успешно удален'
    });

  } catch (error) {
    await transaction.rollback();
    console.error('Ошибка удаления платежа:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Ошибка удаления платежа',
      error: error.message
    });
  }
};

/**
 * Ручная корректировка баланса поставщика (задаётся итоговая сумма)
 * POST /api/payments/supplier/:supplierId/balance-adjustments
 */
const adjustSupplierBalance = async (req, res) => {
  const transaction = await sequelize.transaction();
  let transactionFinished = false;

  try {
    const supplier = await Supplier.findByPk(req.params.supplierId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!supplier) {
      await transaction.rollback();
      transactionFinished = true;
      return res.status(404).json({ success: false, message: 'Поставщик не найден' });
    }

    const currentBalance = await recalculateSupplierDebt(supplier.id, { transaction });
    const plan = buildBalanceAdjustmentPlan({
      actor: req.user,
      supplierId: supplier.id,
      currentBalance,
      targetBalance: req.body.targetBalance,
      comment: req.body.comment,
    });

    const adjustment = await SupplierBalanceAdjustment.create(plan, { transaction });
    const balance = await recalculateSupplierDebt(supplier.id, { transaction });

    await transaction.commit();
    transactionFinished = true;

    return res.status(201).json({
      success: true,
      message: 'Сумма расчётов с поставщиком изменена',
      data: { adjustment, balance },
    });
  } catch (error) {
    if (!transactionFinished) await transaction.rollback();

    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }

    console.error('Ошибка корректировки баланса поставщика:', error);
    return res.status(500).json({
      success: false,
      message: 'Ошибка корректировки баланса поставщика',
    });
  }
};

module.exports = {
  getPayments,
  getPaymentsBySupplier,
  adjustSupplierBalance,
  createPayment,
  getPaymentById,
  updatePayment,
  deletePayment,
  recalculateSupplierDebt // Экспортируем для использования в других контроллерах
};
