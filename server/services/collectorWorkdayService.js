const { Op } = require('sequelize');

const format = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit',
});

function currentWorkday() {
  const parts = Object.fromEntries(format.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function workdayFilters(day, today) {
  const start = new Date(`${day}T00:00:00+05:00`);
  const end = new Date(start.getTime() + 86400000);
  const withinDay = { [Op.gte]: start, [Op.lt]: end };
  return { withinDay, activeWindow: day === today ? { [Op.lt]: end } : withinDay };
}

function toCents(amount) {
  return Math.round(Number(amount) * 100);
}

function orderAmountDue(order) {
  return order.settlementType === 'consignment' ? 0 : Math.max(0, toCents(order.totalAmount) - toCents(order.paidAmount)) / 100;
}

function canRecordCollectionPayment(order) {
  return order.type === 'purchase'
    && order.settlementType === 'standard'
    && ['В сборе', 'Забрана', 'Принята на складе', 'Закрыта'].includes(order.status);
}

module.exports = { currentWorkday, workdayFilters, toCents, orderAmountDue, canRecordCollectionPayment };
