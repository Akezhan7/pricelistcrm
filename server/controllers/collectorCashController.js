const { Op } = require('sequelize');
const { sequelize, CollectorTask, CollectorCashMovement, Order, Payment, User } = require('../models');
const { lockAndCheckOrder } = require('../services/supplierOrderApprovalService');
const { assertOrderHasSupplier } = require('../services/orderSupplierPolicyService');
const { currentWorkday, workdayFilters, toCents, orderAmountDue, canRecordCollectionPayment } = require('../services/collectorWorkdayService');
const { recordOrderPayment } = require('./orderController');

const COLLECTOR_ROLES = ['collector', 'admin'];

function fail(message, statusCode = 409) {
  throw Object.assign(new Error(message), { statusCode });
}

async function payCollectedOrder(req, res) {
  const payment = await sequelize.transaction(async (transaction) => {
    const assignment = { id: req.params.id, assignedTo: req.user.id };
    const ref = await CollectorTask.findOne({ where: assignment, attributes: ['orderId'], transaction });
    if (!ref) fail('Задание не найдено', 404);
    const order = await Order.findByPk(ref.orderId, { transaction, lock: true });
    const task = await CollectorTask.findOne({ where: assignment, transaction, lock: true });
    if (!order?.isActive || !task) fail('Задание не найдено', 404);
    const existing = await Payment.findOne({ where: { collectorTaskId: task.id }, transaction });
    if (existing) return existing;
    if (task.status === 'pending') fail('Сначала примите заявку в работу');
    if (order.settlementType !== 'standard') fail('Консигнация не оплачивается при заборе');
    if (!canRecordCollectionPayment(order)) fail('Заявка сейчас недоступна для оплаты');
    await lockAndCheckOrder(order, transaction, 'payment');
    assertOrderHasSupplier(order);
    const amount = orderAmountDue(order);
    if (amount === 0) fail('Заявка уже оплачена');
    if (toCents(amount) !== toCents(req.body.expectedAmount)) fail('Остаток к оплате изменился. Проверьте сумму');
    return recordOrderPayment({
      order,
      paymentAmount: amount,
      newPaidAmount: Number(order.totalAmount),
      actorId: req.user.id,
      comment: 'Оплата отмечена сборщиком',
      collectorTaskId: task.id,
      transaction,
    });
  });
  res.json({ success: true, data: { paymentId: payment.id, amount: payment.amount } });
}

async function recordMovement(req, res) {
  const { day, collectorId, type, amount, requestId } = req.body;
  if (day > currentWorkday()) fail('Дата движения не может быть в будущем', 400);
  const collector = await User.findOne({ where: { id: collectorId, role: COLLECTOR_ROLES }, attributes: ['id'] });
  if (!collector) fail('Сборщик не найден', 404);
  const [entry] = await CollectorCashMovement.findOrCreate({
    where: { requestId },
    defaults: { day, collectorId: collector.id, type, amount, createdBy: req.user.id },
  });
  if (entry.day !== day || entry.collectorId !== collector.id || entry.type !== type || toCents(entry.amount) !== toCents(amount)) {
    fail('Запрос с этим номером уже использован');
  }
  res.json({ success: true, data: entry });
}

async function getSummary(req, res) {
  const today = currentWorkday();
  const { day = today, collectorId } = req.query;
  if (day > today) fail('Выберите текущую или прошлую дату', 400);
  const { withinDay, activeWindow } = workdayFilters(day, today);
  const assignment = collectorId ? { assignedTo: collectorId } : {};
  const [movements, payments, collectors] = await Promise.all([
    CollectorCashMovement.findAll({
      where: { day, ...(collectorId ? { collectorId } : {}) },
      attributes: ['id', 'type', 'amount', 'collectorId', 'createdAt'],
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
    }),
    Payment.findAll({
      where: { paymentDate: withinDay, paymentMethod: 'Наличные' },
      attributes: ['amount', 'collectorTaskId'],
      include: [{ model: CollectorTask, as: 'collectionTask', required: true, where: assignment, attributes: ['id', 'orderId'] }],
    }),
    User.findAll({ where: { role: COLLECTOR_ROLES }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
  ]);
  const paidByOrder = new Map();
  for (const payment of payments) {
    const { orderId } = payment.collectionTask;
    paidByOrder.set(orderId, (paidByOrder.get(orderId) || 0) + toCents(payment.amount));
  }
  const tasks = await CollectorTask.findAll({
    where: {
      ...assignment,
      [Op.or]: [
        { createdAt: withinDay },
        { status: ['pending', 'in_progress'], createdAt: activeWindow },
        { collectedAt: withinDay },
        { id: payments.map((payment) => payment.collectorTaskId) },
      ],
    },
    include: [{
      model: Order, as: 'order', required: true,
      where: { isActive: true, type: 'purchase', status: { [Op.ne]: 'Отменена' } },
      attributes: ['id', 'totalAmount', 'paidAmount', 'settlementType'],
    }],
  });
  const orders = new Map(tasks.map(({ order }) => [order.id, order]));
  let purchases = 0;
  let plannedCash = 0;
  let remainingAtPickup = 0;
  let consignmentOutstanding = 0;
  for (const order of orders.values()) {
    purchases += toCents(order.totalAmount);
    if (order.settlementType === 'standard') {
      const remaining = toCents(orderAmountDue(order));
      plannedCash += remaining + (paidByOrder.get(order.id) || 0);
      remainingAtPickup += remaining;
    } else if (order.settlementType === 'consignment') {
      consignmentOutstanding += Math.max(0, toCents(order.totalAmount) - toCents(order.paidAmount));
    }
  }
  const issued = movements.reduce((sum, movement) => sum + (movement.type === 'issue' ? toCents(movement.amount) : 0), 0);
  const returned = movements.reduce((sum, movement) => sum + (movement.type === 'return' ? toCents(movement.amount) : 0), 0);
  const paid = [...paidByOrder.values()].reduce((sum, amount) => sum + amount, 0);
  res.json({ success: true, data: {
    totals: {
      purchases: purchases / 100,
      plannedCash: plannedCash / 100,
      remainingAtPickup: remainingAtPickup / 100,
      consignmentOutstanding: consignmentOutstanding / 100,
      issued: issued / 100,
      paid: paid / 100,
      returned: returned / 100,
      balance: (issued - paid - returned) / 100,
    },
    collectors, movements,
  } });
}

module.exports = { getSummary, recordMovement, payCollectedOrder };
