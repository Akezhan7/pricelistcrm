const { SupplierResponseNotification } = require('../models');

const PENDING_SUPPLIER_RESPONSE_STATUSES = ['awaiting_buyer', 'manual_review'];

function summarizeSupplierResponse(request, response) {
  const counts = { price: 0, quantity: 0, replacement: 0, unavailable: 0 };
  const priceChanges = [];
  const originals = new Map(request.requestSnapshot.items.map((item) => [item.orderItemId, item]));
  const manual = request.status === 'manual_review' ? request.acceptedSnapshot?.manualResponse : null;
  const agreed = new Map((manual || []).map((item) => [item.orderItemId, item]));

  for (const item of response) {
    const original = originals.get(item.orderItemId);
    const previous = agreed.get(item.orderItemId) || original;
    if (item.availability === 'unavailable') {
      if (previous.availability !== 'unavailable') counts.unavailable++;
      continue;
    }
    if (item.availability === 'replacement' && (previous.availability !== 'replacement'
      || item.replacementDescription !== previous.replacementDescription)) counts.replacement++;
    if (item.quantity !== previous.quantity) counts.quantity++;
    if (previous.availability !== 'unavailable' && item.unitPrice !== previous.unitPrice) {
      counts.price++;
      const name = [original.name, original.variationValue].filter(Boolean).join(' · ');
      priceChanges.push({ name, from: previous.unitPrice, to: item.unitPrice });
    }
  }
  return { counts, priceChanges };
}

async function queueSupplierResponseNotification({ request, supplier, response, transaction }) {
  if (!process.env.KASPIBOT_CRM_TOKEN?.trim()) return;

  const { counts, priceChanges } = summarizeSupplierResponse(request, response);

  await SupplierResponseNotification.create({
    requestId: request.id,
    payload: {
      orderId: request.orderId,
      orderNumber: request.requestSnapshot.orderNumber,
      supplierName: supplier.name,
      counts,
      priceChanges: priceChanges.slice(0, 3),
    },
  }, { transaction });
}

module.exports = { queueSupplierResponseNotification, summarizeSupplierResponse, PENDING_SUPPLIER_RESPONSE_STATUSES };
