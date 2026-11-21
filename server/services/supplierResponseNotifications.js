const { SupplierResponseNotification } = require('../models');

async function queueSupplierResponseNotification({ request, supplier, response, transaction }) {
  if (!process.env.KASPIBOT_CRM_TOKEN?.trim()) return;

  const counts = { price: 0, quantity: 0, replacement: 0, unavailable: 0 };
  const priceChanges = [];
  const originals = new Map(request.requestSnapshot.items.map((item) => [item.orderItemId, item]));

  for (const item of response) {
    const original = originals.get(item.orderItemId);
    if (item.availability === 'unavailable') {
      counts.unavailable++;
      continue;
    }
    if (item.availability === 'replacement') counts.replacement++;
    if (item.quantity !== original.quantity) counts.quantity++;
    if (item.unitPrice !== original.unitPrice) {
      counts.price++;
      if (priceChanges.length < 3) {
        const name = [original.name, original.variationValue].filter(Boolean).join(' · ');
        priceChanges.push({ name, from: original.unitPrice, to: item.unitPrice });
      }
    }
  }

  await SupplierResponseNotification.create({
    requestId: request.id,
    payload: {
      orderId: request.orderId,
      orderNumber: request.requestSnapshot.orderNumber,
      supplierName: supplier.name,
      counts,
      priceChanges,
    },
  }, { transaction });
}

module.exports = { queueSupplierResponseNotification };
