const assert = require('assert/strict');
const { normalizeSupplierResponse, buildRequestSnapshot, hashSnapshot, buildAcceptedItems,
  assertSupplierApprovalAllowsAction } = require('../services/supplierOrderApprovalService');

const items = [
  { id: 11, productId: 1, productVariationId: null, quantity: 10, priceAtPurchase: '2.10', product: { name: 'Хомут', article: 'A' } },
  { id: 12, productId: 1, productVariationId: 5, quantity: 4, priceAtPurchase: '3.20', product: { name: 'Хомут', article: 'A' }, variation: { name: 'Размер', value: '4×350', sku: 'A-350' } },
];
const snapshot = buildRequestSnapshot({ id: 9, orderNumber: 'ORD-9', supplierId: 7, type: 'purchase', notes: 'secret' }, items, 'Для поставщика');
assert.equal(JSON.stringify(snapshot).includes('secret'), false);
assert.equal(snapshot.items[1].variationValue, '4×350');
assert.equal(snapshot.items[1].variationSku, 'A-350');
assert.equal(hashSnapshot(snapshot), hashSnapshot(buildRequestSnapshot({ id: 9, orderNumber: 'ORD-9', supplierId: 7, type: 'purchase' }, [...items].reverse(), 'Для поставщика')));
assert.notEqual(hashSnapshot(snapshot), hashSnapshot({ ...snapshot, supplierId: 8 }));
const response = [
  { orderItemId: 11, availability: 'available', quantity: 7, unitPrice: '2.30', comment: '' },
  { orderItemId: 12, availability: 'replacement', quantity: 3, unitPrice: '3.10', replacementDescription: '4×350' },
];
const normalized = normalizeSupplierResponse(snapshot, response);
assert.equal(normalized[0].unitPrice, '2.30');
const replacementPhoto = { url: '/uploads/supplier-response-test.png', sha256: 'test-digest' };
assert.deepEqual(normalizeSupplierResponse(snapshot, response, new Map([[12, replacementPhoto]]))[1].replacementPhoto, replacementPhoto);
assert.equal(normalizeSupplierResponse(snapshot, [response[0], { ...response[1], replacementPhoto }])[1].replacementPhoto, undefined);
assert.throws(() => normalizeSupplierResponse(snapshot, response, new Map([[11, replacementPhoto]])), { statusCode: 400 });
const full = normalizeSupplierResponse(snapshot, snapshot.items.map((item) => ({ orderItemId: item.orderItemId, availability: 'available', quantity: item.quantity, unitPrice: '4.00' })));
assert.equal(buildAcceptedItems({ snapshot, response: full }).status, 'Подтверждена');
const increased = normalizeSupplierResponse(snapshot, [{ ...full[0], quantity: 11 }, full[1]]);
assert.equal(buildAcceptedItems({ snapshot, response: increased }).items[0].quantity, 11);
for (const bad of [response.slice(0, 1), [response[0], response[0]], [{ ...response[0], orderItemId: 99 }, response[1]],
  [{ ...response[0], quantity: 2147483648 }, response[1]], [{ ...response[0], quantity: 1.5 }, response[1]],
  [{ ...response[0], unitPrice: '' }, response[1]], [{ ...response[0], unitPrice: '-1' }, response[1]],
  [{ ...response[0], unitPrice: '1.001' }, response[1]], [response[0], { ...response[1], replacementDescription: '' }]]) {
  assert.throws(() => normalizeSupplierResponse(snapshot, bad), { statusCode: 400 });
}
const accepted = buildAcceptedItems({ snapshot, response: normalized, replacements: { 12: { productId: 2, productVariationId: null } }, lifecycleItemIds: [] });
assert.equal(accepted.items[0].id, 11);
assert.equal(accepted.items[1].productId, 2);
assert.equal(accepted.totalAmount, '25.40');
assert.equal(accepted.status, 'Частично подтверждена');
assert.throws(() => buildAcceptedItems({ snapshot, response: normalized, replacements: {}, lifecycleItemIds: [] }), { statusCode: 400 });
assert.throws(() => buildAcceptedItems({ snapshot, response: normalized, replacements: { 12: { productId: 2 } }, lifecycleItemIds: [12] }), { statusCode: 409 });
const unavailable = normalizeSupplierResponse(snapshot, items.map((item) => ({ orderItemId: item.id, availability: 'unavailable', quantity: 0 })));
assert.throws(() => buildAcceptedItems({ snapshot, response: unavailable, replacements: {}, lifecycleItemIds: [] }), { statusCode: 409 });
assert.doesNotThrow(() => assertSupplierApprovalAllowsAction({ order: { status: 'Создана' }, request: null, action: 'edit' }));
for (const action of ['edit', 'advance', 'payment']) {
  assert.throws(() => assertSupplierApprovalAllowsAction({ order: { status: 'Отправлена поставщику' }, request: { status: 'awaiting_buyer' }, action }), { statusCode: 409 });
}
assert.throws(() => assertSupplierApprovalAllowsAction({ order: { status: 'Подтверждена' }, request: { status: 'accepted' }, action: 'edit' }), { statusCode: 409 });
assert.doesNotThrow(() => assertSupplierApprovalAllowsAction({ order: { status: 'Подтверждена' }, request: { status: 'accepted' }, action: 'advance' }));
assert.throws(() => assertSupplierApprovalAllowsAction({ order: { status: 'Закрыта' }, request: { status: 'accepted' }, action: 'edit' }), { statusCode: 409 });
assert.doesNotThrow(() => assertSupplierApprovalAllowsAction({ order: { status: 'Принята на складе' }, request: { status: 'accepted' }, action: 'edit', hasReceipt: true }));
console.log('Supplier order approval rules tests passed');
