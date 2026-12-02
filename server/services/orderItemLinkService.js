const { Op } = require('sequelize');
const { ProcurementListItem, ProcurementList, ProductLifecyclePurchase, ProductActionHistory } = require('../models');

const releaseOrderItemLinks = async ({ order, orderItemIds, actorId, transaction, clearSelectedSupplier = false }) => {
  if (orderItemIds.length === 0) return;

  const [linkedProcurementItems, lifecyclePurchases] = await Promise.all([
    ProcurementListItem.findAll({
      where: { orderItemId: { [Op.in]: orderItemIds } },
      transaction,
      lock: true,
    }),
    ProductLifecyclePurchase.findAll({
      where: { orderId: order.id, orderItemId: { [Op.in]: orderItemIds } },
      transaction,
      lock: true,
    }),
  ]);

  let targetList = await ProcurementList.findOne({
    where: { status: 'open' },
    transaction,
    lock: true,
  });
  if (!targetList && linkedProcurementItems.length > 0) {
    targetList = await ProcurementList.findByPk(linkedProcurementItems[0].procurementListId, {
      transaction,
      lock: true,
    });
    if (targetList) await targetList.update({ status: 'open', processedAt: null }, { transaction });
  }

  const releasedFields = {
    orderItemId: null,
    ...(clearSelectedSupplier ? { selectedSupplierId: null, purchasePrice: null } : {}),
  };
  for (const item of linkedProcurementItems) {
    if (!targetList) {
      await item.update(releasedFields, { transaction });
      continue;
    }
    // Товар могли добавить в лист заново после оформления — тогда ждущая позиция уже есть.
    const duplicate = await ProcurementListItem.findOne({
      where: {
        procurementListId: targetList.id,
        productId: item.productId,
        orderItemId: null,
        id: { [Op.ne]: item.id },
      },
      transaction,
      lock: true,
    });
    if (duplicate) await item.destroy({ transaction });
    else if (Number(item.procurementListId) === Number(targetList.id)) {
      await item.update(releasedFields, { transaction });
    } else {
      await item.update({ ...releasedFields, procurementListId: targetList.id }, { transaction });
    }
  }

  for (const purchase of lifecyclePurchases) {
    await purchase.destroy({ transaction });
    await ProductActionHistory.create({
      productId: purchase.productId,
      actorId,
      actionType: 'purchase_order_line_released',
      fromStatus: 'purchase',
      toStatus: 'purchase',
      message: 'Lifecycle purchase released after order line removal',
      metadata: { orderId: order.id, orderItemId: purchase.orderItemId },
      createdAt: new Date(),
    }, { transaction });
  }
};

module.exports = { releaseOrderItemLinks };
