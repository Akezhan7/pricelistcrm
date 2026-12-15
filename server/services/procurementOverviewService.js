const { Op } = require('sequelize');
const { SupplierOrderRequest, WarehouseReceipt } = require('../models');
const { currentWorkday, workdayFilters } = require('./collectorWorkdayService');
const { PENDING_SUPPLIER_RESPONSE_STATUSES } = require('./supplierResponseNotifications');

const PROCUREMENT_QUEUES = ['awaiting-supplier', 'received-today'];

async function procurementQueueWhere(queue, day = currentWorkday()) {
  if (queue === 'awaiting-supplier') {
    const responses = await SupplierOrderRequest.findAll({
      where: { status: PENDING_SUPPLIER_RESPONSE_STATUSES },
      attributes: ['orderId'],
      group: ['orderId'],
      raw: true,
    });
    return {
      type: 'purchase',
      status: 'Отправлена поставщику',
      ...(responses.length && { id: { [Op.notIn]: responses.map(({ orderId }) => orderId) } }),
    };
  }

  const { withinDay } = workdayFilters(day, day);
  const receipts = await WarehouseReceipt.findAll({
    where: { receivedAt: withinDay },
    attributes: ['orderId'],
    group: ['orderId'],
    raw: true,
  });
  return { type: 'purchase', id: { [Op.in]: receipts.map(({ orderId }) => orderId) } };
}

module.exports = { PROCUREMENT_QUEUES, procurementQueueWhere };
