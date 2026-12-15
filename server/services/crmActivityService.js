const { Op } = require('sequelize');
const { sequelize, Order, WarehouseReceipt, Payment, Product, EmployeeTask } = require('../models');
const { currentWorkday } = require('./collectorWorkdayService');
const { EMPLOYEE_TASK_STATUSES } = require('./employeeTaskService');

const CRM_ACTIVITY_PERIODS = ['1', '7', '30'];
const DAY_MS = 86_400_000;

async function groupByWorkday(model, dateColumn, where, aggregate, include) {
  const date = sequelize.col(`${model.name}.${dateColumn}`);
  const workday = sequelize.cast(sequelize.fn('timezone', 'Asia/Qyzylorda', date), 'date');
  const rows = await model.findAll({
    attributes: [[workday, 'day'], [aggregate, 'value']],
    where,
    include,
    group: [workday],
    raw: true,
  });
  return new Map(rows.map(({ day, value }) => [day, Number(value)]));
}

async function getCrmActivity({ days, assignedTaskIds, includeProductLaunches }) {
  const today = currentWorkday();
  const utcMidnight = Date.parse(`${today}T00:00:00Z`);
  const dates = Array.from({ length: days }, (_, index) => (
    new Date(utcMidnight - (days - index - 1) * DAY_MS).toISOString().slice(0, 10)
  ));
  const start = new Date(`${dates[0]}T00:00:00+05:00`);
  const end = new Date(Date.parse(`${today}T00:00:00+05:00`) + DAY_MS);
  const range = { [Op.gte]: start, [Op.lt]: end };
  const purchase = { type: 'purchase', isActive: true };
  const count = (field) => sequelize.fn('COUNT', sequelize.col(field));

  const [orders, receipts, payments, tasks, launches] = await Promise.all([
    groupByWorkday(Order, 'created_at', { createdAt: range, ...purchase }, count('Order.id')),
    groupByWorkday(WarehouseReceipt, 'received_at', { receivedAt: range },
      sequelize.fn('COUNT', sequelize.fn('DISTINCT', sequelize.col('WarehouseReceipt.order_id'))),
      [{ model: Order, as: 'order', attributes: [], required: true, where: purchase }]),
    groupByWorkday(Payment, 'payment_date', { paymentDate: range }, sequelize.fn('SUM', sequelize.col('Payment.amount'))),
    groupByWorkday(EmployeeTask, 'completed_at', {
      completedAt: range,
      status: EMPLOYEE_TASK_STATUSES.DONE,
      ...(assignedTaskIds && { id: { [Op.in]: assignedTaskIds } }),
    }, count('EmployeeTask.id')),
    includeProductLaunches && groupByWorkday(Product, 'lifecycle_completed_at',
      { lifecycleCompletedAt: range }, count('Product.id')),
  ]);

  return dates.map((day) => ({
    day,
    orders: orders.get(day) ?? 0,
    receipts: receipts.get(day) ?? 0,
    payments: payments.get(day) ?? 0,
    tasks: tasks.get(day) ?? 0,
    ...(launches && { launches: launches.get(day) ?? 0 }),
  }));
}

module.exports = { CRM_ACTIVITY_PERIODS, getCrmActivity };
