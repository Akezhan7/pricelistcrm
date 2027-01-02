// Destructive setup is restricted to the disposable local test database.
const assert = require('assert/strict');
if (process.env.DB_NAME !== 'crm_supplier_portal_test' || process.env.DB_HOST !== '127.0.0.1' || process.env.DB_PORT !== '55439') {
  throw new Error('Use only the dedicated local crm_supplier_portal_test database on 127.0.0.1:55439');
}
process.env.JWT_SECRET = 'supplier-portal-integration-test';
process.env.CLIENT_URL = 'https://crm.example.test';
process.env.KASPIBOT_CRM_TOKEN = 'integration-test-service-token';
const express = require('express');
const jwt = require('jsonwebtoken');
const { sequelize, User, Supplier, Product, ProductSupplier, Order, OrderItem, SupplierOrderRequest, SupplierPortalAccount,
  OrderCorrection, ProductLifecyclePurchase, ProcurementList, ProcurementListItem, CollectorTask, ProductVariation,
  Market, Sector, ProductAsset, ProductDumping, ProductMarketplaceListing, Payment, WarehouseReceipt,
  EmployeeTask, EmployeeTaskAssignee } = require('../models');
const migration = require('../migrations/20261109000000-create-supplier-portal');
const passwordlessMigration = require('../migrations/20261111000000-allow-passwordless-supplier-accounts');
const notificationsMigration = require('../migrations/20261121000000-create-supplier-response-notifications');
const supplierSearchMigration = require('../migrations/20261128000000-create-supplier-search-tasks');
const collectorCashMigration = require('../migrations/20261128000001-add-collector-cash');
const priceRequestMigration = require('../migrations/20261214000000-create-supplier-price-requests');
const { startNotificationApi } = require('../services/supplierResponseNotificationApi');
const { publishSupplierRequest, submitSupplierResponse, decideSupplierResponse } = require('../services/supplierOrderApprovalService');
let server;
let notificationServer;

async function main() {
  await sequelize.sync({ force: true });
  await priceRequestMigration.down(sequelize.getQueryInterface());
  await notificationsMigration.down(sequelize.getQueryInterface());
  await migration.down(sequelize.getQueryInterface());
  await migration.up(sequelize.getQueryInterface());
  await passwordlessMigration.up(sequelize.getQueryInterface());
  await passwordlessMigration.down(sequelize.getQueryInterface());
  await passwordlessMigration.up(sequelize.getQueryInterface());
  await notificationsMigration.up(sequelize.getQueryInterface());
  await supplierSearchMigration.down(sequelize.getQueryInterface());
  await supplierSearchMigration.up(sequelize.getQueryInterface());
  await collectorCashMigration.down(sequelize.getQueryInterface());
  await collectorCashMigration.up(sequelize.getQueryInterface());
  await priceRequestMigration.up(sequelize.getQueryInterface());
  const admin = await User.create({ name: 'Тест администратор', email: 'portal-admin@example.test', password: 'test123456', role: 'admin' });
  const buyer = await User.create({ name: 'Тест закупщик', email: 'portal-buyer@example.test', password: 'test123456', role: 'purchase_manager' });
  const collector = await User.create({ name: 'Тест сборщик', email: 'portal-collector@example.test', password: 'test123456', role: 'collector' });
  const warehouseOperator = await User.create({ name: 'Тест приёмщик', email: 'portal-warehouse@example.test', password: 'test123456', role: 'warehouse_operator' });
  const suppliers = await Supplier.bulkCreate([1, 2].map((i) => ({ name: `Поставщик ${i}`, address: 'Тестовый адрес', phone: '77000000000' })));
  const products = await Product.bulkCreate([1, 2, 3, 4, 5, 6].map((i) => ({ name: `Товар ${i}`, article: `PORTAL-${i}`, costPrice: '2.10', sellingPrice: 5, currentStock: 100 })));
  const variation = await ProductVariation.create({ productId: products[5].id, name: 'Размер', value: '4×350', sku: 'PORTAL-6-350', price: 5 });
  const app = express(); app.use(express.json());
  app.use('/api/supplier-portal', require('../routes/supplierPortal'));
  app.use('/api/suppliers', require('../routes/suppliers'));
  app.use('/api/orders', require('../routes/orders'));
  app.use('/api/warehouse', require('../routes/warehouse'));
  app.use('/api/payments', require('../routes/payments'));
  app.use('/api/analytics', require('../routes/analytics'));
  app.use('/api/collector', require('../routes/collector'));
  app.use('/api/procurement-lists', require('../routes/procurementLists'));
  server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const adminToken = jwt.sign({ id: admin.id }, process.env.JWT_SECRET);
  const buyerToken = jwt.sign({ id: buyer.id }, process.env.JWT_SECRET);
  const warehouseToken = jwt.sign({ id: warehouseOperator.id }, process.env.JWT_SECRET);
  notificationServer = await startNotificationApi({ token: process.env.KASPIBOT_CRM_TOKEN, port: 0 });
  assert.equal(notificationServer.address().address, '127.0.0.1');
  const notificationUrl = `http://127.0.0.1:${notificationServer.address().port}/supplier-responses`;
  const serviceHeaders = { Authorization: `Bearer ${process.env.KASPIBOT_CRM_TOKEN}`, 'Content-Type': 'application/json' };
  const flagsUrl = (sku) => new URL(`/kaspi-products/${sku}/flags`, notificationUrl);
  const readFlags = async (sku) => {
    const result = await fetch(flagsUrl(sku), { headers: serviceHeaders });
    assert.equal(result.status, 200);
    return result.json();
  };
  await ProductMarketplaceListing.bulkCreate([
    { productId: products[0].id, marketplace: 'kaspi', status: 'published', url: 'https://kaspi.kz/shop/p/test-product-910000101/?c=750000000', productCode: '910000102' },
    { productId: products[1].id, marketplace: 'kaspi', status: 'published', url: 'https://l.kaspi.kz/shop/link', productCode: '910000103' },
  ]);
  await ProductDumping.bulkCreate([0, 1].map((index) => ({ productId: products[index].id, connectedAt: new Date() })));
  assert.equal((await fetch(flagsUrl('910000101'), { headers: { Authorization: `Bearer ${buyerToken}` } })).status, 401);
  assert.equal((await fetch(flagsUrl('broken'), { headers: serviceHeaders })).status, 400);
  assert.deepEqual(await readFlags('910000101'), { status: 'matched', dumpingConnected: true });
  assert.deepEqual(await readFlags('910000102'), { status: 'not_linked' });
  assert.deepEqual(await readFlags('910000103'), { status: 'matched', dumpingConnected: true });
  await ProductMarketplaceListing.create({
    productId: products[2].id, marketplace: 'kaspi', status: 'published', url: 'https://kaspi.kz/shop/p/910000103/',
  });
  assert.deepEqual(await readFlags('910000103'), { status: 'ambiguous' });
  async function http(path, { token = buyerToken, method = 'GET', body, status = 200 } = {}) {
    const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
    return result.data;
  }
  await http(`/suppliers/${suppliers[0].id}/portal-account`, { method: 'PUT', token: adminToken, body: { login: 'supplier-a', password: 'test123456', isActive: true } });
  await http(`/suppliers/${suppliers[1].id}/portal-account`, { method: 'PUT', token: adminToken, body: { login: 'supplier-b', password: 'test123456', isActive: true } });
  await http(`/suppliers/${suppliers[0].id}/portal-account`, { token: buyerToken, status: 403 });
  const supplierSession = await http('/supplier-portal/auth/login', { method: 'POST', body: { login: 'supplier-a', password: 'test123456' } });
  const supplierB = await http('/supplier-portal/auth/login', { method: 'POST', body: { login: 'supplier-b', password: 'test123456' } });
  assert.equal((await http('/supplier-portal/orders', { token: supplierSession.token })).orders.length, 0);
  await http('/orders', { token: supplierSession.token, status: 401 });
  await http('/supplier-portal/me', { token: adminToken, status: 401 });
  let number = 0;
  async function makeOrder(count = 5) {
    const order = await Order.create({ orderNumber: `PORTAL-TEST-${++number}`, supplierId: suppliers[0].id, createdBy: buyer.id, totalAmount: (count * 10 * 2.1).toFixed(2), notes: 'private order note' });
    await OrderItem.bulkCreate(products.slice(0, count).map((product) => ({ orderId: order.id, productId: product.id, quantity: 10, priceAtPurchase: '2.10', totalPrice: '21.00', notes: 'private item note' })));
    return order;
  }
  const order = await makeOrder();
  const published = await Promise.all([1, 2].map(() => publishSupplierRequest({ orderId: order.id, actorId: buyer.id, publicComment: 'Публичный комментарий' })));
  assert.equal(published[0].id, published[1].id);
  const request = published[0];
  const unavailableItem = request.requestSnapshot.items[3];
  const reportedUnavailable = {
    productId: unavailableItem.productId, supplierRequestId: request.id, orderItemId: unavailableItem.orderItemId,
  };
  assert.equal(await SupplierOrderRequest.count({ where: { orderId: order.id } }), 1);
  await assert.rejects(SupplierOrderRequest.create({ orderId: order.id, supplierId: suppliers[0].id, revision: 99,
    status: 'awaiting_supplier', requestSnapshot: request.requestSnapshot, contentHash: request.contentHash, publishedBy: buyer.id }),
  { name: 'SequelizeUniqueConstraintError' });
  const details = await http(`/supplier-portal/orders/${order.id}`, { token: supplierSession.token });
  await http('/collector/supplier-search', { method: 'POST', body: reportedUnavailable, status: 409 });
  assert.equal(JSON.stringify(details).includes('private'), false);
  await http(`/supplier-portal/orders/${order.id}`, { token: supplierB.token, status: 404 });
  const rows = request.requestSnapshot.items.map((item, i) => ({ orderItemId: item.orderItemId, availability: i === 3 ? 'unavailable' : i === 4 ? 'replacement' : 'available', quantity: i === 3 ? 0 : i === 1 ? 7 : 10,
    unitPrice: i === 2 ? '2.30' : '2.10', replacementDescription: i === 4 ? 'Хомут 4×350' : '' }));
  const account = await SupplierPortalAccount.findOne({ where: { supplierId: suppliers[0].id } });
  await Promise.all([1, 2].map(() => submitSupplierResponse({ orderId: order.id, requestId: request.id, supplierId: suppliers[0].id, supplierAccountId: account.id, items: rows })));
  assert.equal((await fetch(notificationUrl, { headers: { Authorization: `Bearer ${buyerToken}` } })).status, 401);
  assert.equal((await fetch(`${base}/supplier-responses`, { headers: serviceHeaders })).status, 404);
  const pending = async () => (await (await fetch(notificationUrl, { headers: serviceHeaders })).json()).notifications;
  const [notification, ...duplicates] = await pending();
  assert.deepEqual(duplicates, []);
  assert.equal(notification.orderUrl, `https://crm.example.test/orders/${order.id}`);
  assert.equal(notification.supplierName, suppliers[0].name);
  assert.deepEqual(notification.counts, { price: 1, quantity: 1, replacement: 1, unavailable: 1 });
  assert.deepEqual(notification.priceChanges, [{ name: products[2].name, from: '2.10', to: '2.30' }]);
  const inboxPath = '/orders/supplier-responses/pending';
  await http(inboxPath, { token: supplierSession.token, status: 401 });
  await http(inboxPath, { token: warehouseToken, status: 403 });
  const [inboxEntry] = await http(inboxPath);
  assert.equal(inboxEntry.requestId, request.id);
  assert.equal(inboxEntry.orderId, order.id);
  assert.equal(inboxEntry.status, 'awaiting_buyer');
  assert.deepEqual(inboxEntry.priceChanges, notification.priceChanges);
  const buyerOrder = (await http('/orders')).orders.find(({ id }) => id === order.id);
  const warehouseOrder = (await http('/orders', { token: warehouseToken })).orders.find(({ id }) => id === order.id);
  assert.equal(buyerOrder.hasPendingSupplierResponse, true);
  assert.equal(warehouseOrder.hasPendingSupplierResponse, undefined);
  const result = `${notificationUrl}/${notification.id}/result`;
  assert.equal((await fetch(result, { method: 'POST', headers: serviceHeaders, body: '{"retryAfterSeconds":60}' })).status, 204);
  assert.deepEqual(await pending(), []);
  assert.deepEqual(await http(inboxPath), [inboxEntry]);
  const { SupplierResponseNotification } = require('../models');
  await SupplierResponseNotification.update({ availableAt: new Date(0) }, { where: { id: notification.id } });
  assert.equal((await pending())[0].id, notification.id);
  for (let i = 0; i < 2; i++) {
    assert.equal((await fetch(result, { method: 'POST', headers: serviceHeaders, body: '{}' })).status, 204);
  }
  assert.deepEqual(await pending(), []);
  const atomicOrder = await makeOrder(1);
  const atomicRequest = await publishSupplierRequest({ orderId: atomicOrder.id, actorId: buyer.id });
  SupplierResponseNotification.addHook('beforeCreate', 'simulateQueueFailure', () => { throw new Error('queue write failed'); });
  try {
    await assert.rejects(submitSupplierResponse({
      orderId: atomicOrder.id, requestId: atomicRequest.id, supplierId: suppliers[0].id,
      supplierAccountId: account.id,
      items: [{ orderItemId: atomicRequest.requestSnapshot.items[0].orderItemId, availability: 'available', quantity: 10, unitPrice: '2.10' }],
    }), /queue write failed/);
    assert.equal((await atomicRequest.reload()).status, 'awaiting_supplier');
    assert.equal(atomicRequest.responseSnapshot, null);
  } finally {
    SupplierResponseNotification.removeHook('beforeCreate', 'simulateQueueFailure');
  }
  assert.equal((await order.reload()).totalAmount, '105.00');
  await http(`/orders/${order.id}/status`, { method: 'PATCH', body: { status: 'Подтверждена' }, status: 409 });
  await http(`/orders/${order.id}/confirm`, { method: 'POST', body: {}, status: 409 });
  await http(`/orders/${order.id}/assign-collector`, { method: 'POST', body: { collectorId: collector.id }, status: 409 });
  await http(`/orders/${order.id}/payment`, { method: 'PATCH', body: { amount: 1 }, status: 409 });
  await http('/payments', { method: 'POST', body: { supplierId: suppliers[0].id, amount: 1, orderIds: [order.id] }, status: 409 });
  await http(`/warehouse/receive/${order.id}`, { method: 'POST', body: { items: request.requestSnapshot.items.map((item) => ({ orderItemId: item.orderItemId, productId: item.productId, expectedQuantity: item.quantity, receivedQuantity: item.quantity })) }, status: 409 });
  const priceLink = { productId: products[2].id, supplierId: suppliers[0].id };
  assert.equal(await ProductSupplier.findOne({ where: priceLink }), null);
  const accept = { orderId: order.id, requestId: request.id, actorId: buyer.id, action: 'accept',
    rememberSupplierPrices: [rows[2].orderItemId],
    replacements: { [rows[4].orderItemId]: { productId: products[5].id, productVariationId: variation.id } } };
  await Promise.all([1, 2].map(() => decideSupplierResponse(accept)));
  assert.equal((await http(inboxPath)).some((entry) => entry.requestId === request.id), false);
  assert.equal((await ProductSupplier.findOne({ where: priceLink })).supplierPrice, '2.30');
  assert.equal((await order.reload()).totalAmount, '79.70');
  assert.equal(order.status, 'Частично подтверждена');
  assert.equal(await OrderCorrection.count({ where: { orderId: order.id } }), 1);
  const final = await OrderItem.findAll({ where: { orderId: order.id }, order: [['id', 'ASC']] });
  assert.equal(final.length, 4); assert.equal(final[3].productId, products[5].id);
  assert.equal(Number((await products[5].reload()).currentStock), 100);
  assert.equal(JSON.stringify(await http(`/supplier-portal/orders/${order.id}`, { token: supplierSession.token })).includes('private'), false);
  await http(`/orders/${order.id}`, { method: 'PUT', body: { notes: 'bypass' }, status: 409 });
  const assigned = await http(`/orders/${order.id}/assign-collector`, { method: 'POST', body: { collectorId: collector.id } });
  const collectorToken = jwt.sign({ id: collector.id }, process.env.JWT_SECRET);
  await http(inboxPath, { token: collectorToken, status: 403 });
  const otherCollector = await User.create({ name: 'Другой сборщик', email: 'other-collector@example.test', password: 'test123456', role: 'collector' });
  const otherCollectorToken = jwt.sign({ id: otherCollector.id }, process.env.JWT_SECRET);
  const tasks = await http('/collector/tasks?bucket=active', { token: collectorToken });
  assert.equal(tasks.tasks[0].order.items.find((item) => item.productId === products[5].id).variation.value, '4×350');
  assert.equal(tasks.pagination.total, 1);
  assert.equal(tasks.tasks[0].order.items[0].priceAtPurchase, undefined);
  assert.equal(tasks.tasks[0].order.amountDue, Number(order.totalAmount));
  const collectorDetail = await http(`/collector/tasks/${assigned.task.id}`, { token: collectorToken });
  assert.equal(collectorDetail.task.order.items[0].product.costPrice, undefined);
  assert.equal(collectorDetail.task.order.items[0].totalPrice, undefined);
  assert.equal((await http('/collector/tasks?bucket=active')).tasks[0].collector.name, collector.name);
  assert.deepEqual((await http('/collector/tasks?bucket=active', { token: otherCollectorToken })).tasks, []);
  await http(`/collector/tasks/${assigned.task.id}`, { token: otherCollectorToken, status: 404 });
  await http(`/orders/${order.id}`, { token: collectorToken, status: 403 });
  await http('/orders', { token: collectorToken, status: 403 });
  await http(`/collector/tasks/${assigned.task.id}/discrepancies`, { method: 'POST', token: collectorToken, body: { comment: 'Отличается упаковка' }, status: 201 });
  assert.ok((await http(`/orders/${order.id}`)).statusHistory.some((entry) => entry.comment.includes('Отличается упаковка')));
  const pendingReceipts = await http('/warehouse/pending-receipts', { token: warehouseToken });
  assert.equal(pendingReceipts.orders.find((row) => row.id === order.id).items.find((item) => item.productId === products[5].id).variation.sku, 'PORTAL-6-350');
  await http(`/collector/tasks/${assigned.task.id}/start`, { method: 'PUT', token: collectorToken, body: {} });
  await http(`/collector/tasks/${assigned.task.id}/complete`, { method: 'PUT', token: collectorToken, body: {} });
  assert.equal((await order.reload()).status, 'Забрана');
  assert.deepEqual((await http('/collector/tasks?bucket=active', { token: collectorToken })).tasks, []);
  const completedTasks = await http('/collector/tasks?bucket=completed', { token: collectorToken });
  assert.equal(completedTasks.tasks[0].id, assigned.task.id);
  assert.equal(completedTasks.stats.completed, 1);
  assert.deepEqual((await http('/collector/tasks?bucket=completed&day=2020-01-01', { token: collectorToken })).tasks, []);
  await http(`/collector/tasks/${assigned.task.id}/complete`, { method: 'PUT', token: collectorToken, body: {}, status: 400 });
  const receiptInput = { items: final.map((item) => ({ orderItemId: item.id, productId: item.productId, expectedQuantity: item.quantity,
    receivedQuantity: item.productId === products[5].id ? item.quantity - 1 : item.quantity })) };
  await http(`/warehouse/receive/${order.id}`, { method: 'POST', token: collectorToken, body: receiptInput, status: 403 });
  const { receipt, hasDiscrepancy } = await http(`/warehouse/receive/${order.id}`, { method: 'POST', token: warehouseToken, body: receiptInput });
  assert.equal(receipt.receivedBy, warehouseOperator.id);
  assert.equal(hasDiscrepancy, true);
  assert.equal(Number((await products[5].reload()).currentStock), 109);
  assert.equal(Number((await products[4].reload()).currentStock), 100);
  assert.equal((await order.reload()).status, 'Принята на складе');
  await assert.rejects(publishSupplierRequest({ orderId: order.id, actorId: buyer.id }), { statusCode: 409 });
  assert.equal(await CollectorTask.count({ where: { orderId: order.id } }), 1);

  const rollbackOrder = await makeOrder(1);
  const rollbackRequest = await publishSupplierRequest({ orderId: rollbackOrder.id, actorId: buyer.id });
  await submitSupplierResponse({ orderId: rollbackOrder.id, requestId: rollbackRequest.id, supplierId: suppliers[0].id, supplierAccountId: account.id,
    items: [{ orderItemId: rollbackRequest.requestSnapshot.items[0].orderItemId, availability: 'available', quantity: 3, unitPrice: '8.00' }] });
  const createCorrection = OrderCorrection.create;
  OrderCorrection.create = async () => { throw new Error('Injected failure'); };
  try { await assert.rejects(decideSupplierResponse({ orderId: rollbackOrder.id, requestId: rollbackRequest.id, actorId: buyer.id, action: 'accept' }), /Injected failure/); }
  finally { OrderCorrection.create = createCorrection; }
  assert.equal((await rollbackOrder.reload()).totalAmount, '21.00');
  assert.equal((await rollbackRequest.reload()).status, 'awaiting_buyer');
  assert.equal((await OrderItem.findOne({ where: { orderId: rollbackOrder.id } })).quantity, 10);
  await decideSupplierResponse({ orderId: rollbackOrder.id, requestId: rollbackRequest.id, actorId: buyer.id, action: 'accept' });
  await decideSupplierResponse({ orderId: rollbackOrder.id, requestId: rollbackRequest.id, actorId: admin.id, action: 'withdraw', reason: 'Нужно изменить состав' });
  const audit = (await rollbackRequest.reload()).decisionHistory;
  assert.deepEqual(audit.map((event) => event.action), ['accept', 'withdraw']);
  assert.equal(audit[0].actorId, buyer.id);
  assert.equal(audit[1].actorId, admin.id);
  const nextRequest = await publishSupplierRequest({ orderId: rollbackOrder.id, actorId: buyer.id });
  assert.equal(nextRequest.revision, 2);
  await http(`/supplier-portal/orders/${rollbackOrder.id}/responses`, { method: 'POST', token: supplierSession.token, body: { requestId: nextRequest.id, items: [] }, status: 400 });
  await http('/supplier-portal/orders/bad-id', { token: supplierSession.token, status: 400 });
  await http(`/supplier-portal/orders/${rollbackOrder.id}/responses`, { method: 'POST', token: supplierB.token,
    body: { requestId: nextRequest.id, items: [] }, status: 404 });

  // Automatic payments skip pending approval; explicitly selected legacy orders remain payable.
  const ordinary = await makeOrder(1);
  await http('/payments', { method: 'POST', status: 201, body: { supplierId: suppliers[0].id, amount: 2, orderIds: [ordinary.id] } });
  assert.equal(Number((await ordinary.reload()).paidAmount), 2);
  const selectedOrders = await Promise.all([makeOrder(1), makeOrder(1), makeOrder(1)]);
  await publishSupplierRequest({ orderId: selectedOrders[2].id, actorId: buyer.id });
  await http('/payments', { method: 'POST', status: 409, body: { supplierId: suppliers[0].id, amount: 1, orderIds: selectedOrders.map((row) => row.id) } });
  await assert.rejects(publishSupplierRequest({ orderId: ordinary.id, actorId: buyer.id }), { statusCode: 409 });
  const pendingBefore = Number((await rollbackOrder.reload()).paidAmount);
  const payment = await http('/payments', { method: 'POST', status: 201, body: { supplierId: suppliers[0].id, amount: 1000 } });
  assert.equal(Number((await rollbackOrder.reload()).paidAmount), pendingBefore);
  await http(`/payments/${payment.id}`, { method: 'PUT', token: adminToken, body: { amount: 1001 } });
  assert.equal(Number((await rollbackOrder.reload()).paidAmount), pendingBefore);
  await http(`/payments/${payment.id}`, { method: 'DELETE', token: adminToken });
  assert.equal(Number((await rollbackOrder.reload()).paidAmount), pendingBefore);

  for (const operation of ['payment', 'collection', 'cancel']) {
    const racing = await makeOrder(1);
    const action = operation === 'payment'
      ? http(`/orders/${racing.id}/payment`, { method: 'PATCH', body: { amount: 1 } })
      : operation === 'collection'
        ? http(`/orders/${racing.id}/assign-collector`, { method: 'POST', body: { collectorId: collector.id } })
        : http(`/orders/${racing.id}/status`, { method: 'PATCH', body: { status: 'Отменена' } });
    const results = await Promise.allSettled([publishSupplierRequest({ orderId: racing.id, actorId: buyer.id }), action]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1, `race: ${operation}`);
    const live = await racing.reload();
    const publishedCount = await SupplierOrderRequest.count({ where: { orderId: racing.id } });
    if (publishedCount) {
      assert.equal(Number(live.paidAmount), 0);
      assert.equal(await CollectorTask.count({ where: { orderId: racing.id } }), 0);
      assert.equal(live.status, 'Отправлена поставщику');
    }
  }

  const reassigned = await makeOrder(1);
  const originalRequest = await publishSupplierRequest({ orderId: reassigned.id, actorId: buyer.id });
  await decideSupplierResponse({ orderId: reassigned.id, requestId: originalRequest.id, actorId: buyer.id, action: 'withdraw', reason: 'Другой поставщик' });
  await http(`/orders/${reassigned.id}`, { method: 'PUT', body: { supplierId: suppliers[1].id } });
  assert.equal((await http(`/orders/${reassigned.id}/supplier-requests`)).accessUrl, null, 'Never share the previous supplier credential after reassignment');
  const newSupplierRequest = await publishSupplierRequest({ orderId: reassigned.id, actorId: buyer.id, publicComment: 'Only supplier B' });
  const oldSupplierHistory = await http(`/supplier-portal/orders/${reassigned.id}`, { token: supplierSession.token });
  assert.equal(oldSupplierHistory.requests.length, 1);
  assert.equal(oldSupplierHistory.requests[0].requestSnapshot.supplierId, suppliers[0].id);
  assert.equal(JSON.stringify(oldSupplierHistory).includes('Only supplier B'), false);
  await http(`/supplier-portal/orders/${reassigned.id}/responses`, { method: 'POST', token: supplierSession.token,
    body: { requestId: newSupplierRequest.id, items: [] }, status: 404 });

  const duplicateReplacement = await makeOrder(2);
  const duplicateRequest = await publishSupplierRequest({ orderId: duplicateReplacement.id, actorId: buyer.id });
  await submitSupplierResponse({ orderId: duplicateReplacement.id, requestId: duplicateRequest.id, supplierId: suppliers[0].id, supplierAccountId: account.id,
    items: duplicateRequest.requestSnapshot.items.map((item) => ({ orderItemId: item.orderItemId, availability: 'replacement', quantity: 5, unitPrice: '2.10', replacementDescription: '4×350' })) });
  await decideSupplierResponse({ orderId: duplicateReplacement.id, requestId: duplicateRequest.id, actorId: buyer.id, action: 'accept',
    replacements: Object.fromEntries(duplicateRequest.requestSnapshot.items.map((item) => [item.orderItemId, { productId: products[5].id, productVariationId: variation.id }])) });
  const duplicated = await OrderItem.findAll({ where: { orderId: duplicateReplacement.id } });
  assert.equal(duplicated.length, 2);
  assert.equal(duplicated.every((item) => item.productId === products[5].id && item.productVariationId === variation.id), true);

  const staleOrder = await makeOrder(1);
  const staleRequest = await publishSupplierRequest({ orderId: staleOrder.id, actorId: buyer.id });
  await OrderItem.update({ priceAtPurchase: '9.00' }, { where: { orderId: staleOrder.id } });
  await assert.rejects(submitSupplierResponse({ orderId: staleOrder.id, requestId: staleRequest.id, supplierId: suppliers[0].id, supplierAccountId: account.id,
    items: staleRequest.requestSnapshot.items.map((item) => ({ orderItemId: item.orderItemId, availability: 'available', quantity: 10, unitPrice: '2.10' })) }), { statusCode: 409 });
  await decideSupplierResponse({ orderId: staleOrder.id, requestId: staleRequest.id, actorId: buyer.id, action: 'withdraw', reason: 'Нужна новая редакция' });
  const revision2 = await publishSupplierRequest({ orderId: staleOrder.id, actorId: buyer.id });
  await submitSupplierResponse({ orderId: staleOrder.id, requestId: revision2.id, supplierId: suppliers[0].id, supplierAccountId: account.id,
    items: revision2.requestSnapshot.items.map((item) => ({ orderItemId: item.orderItemId, availability: 'available', quantity: 10, unitPrice: '2.10' })) });
  const decisionUrl = `/orders/${staleOrder.id}/supplier-requests/${revision2.id}/decision`;
  const reroute = () => http(decisionUrl, { method: 'POST', body: { action: 'reject', reason: 'Уточните цену' } });
  const [revision3, retryReturn] = await Promise.all([reroute(), reroute()]);
  assert.equal(revision3.id, retryReturn.id);
  assert.equal(revision3.revision, 3);
  assert.equal(revision3.status, 'awaiting_supplier');
  assert.equal((await revision2.reload()).decisionReason, 'Уточните цену');
  const detailPath = `/supplier-portal/orders/${staleOrder.id}`;
  const reopened = (await http(detailPath, { token: supplierSession.token })).requests[0];
  assert.equal(reopened.id, revision3.id);
  assert.equal(reopened.requestSnapshot.publicComment, 'Уточните цену');
  assert.equal(reopened.responseSnapshot, null);
  assert.equal(reopened.draftResponse[0].unitPrice, '2.10');
  const corrected = await http(`${detailPath}/responses`, { token: supplierSession.token, method: 'POST', body: {
    requestId: reopened.id, items: [{ ...reopened.draftResponse[0], unitPrice: '3.10' }],
  } });
  assert.equal(corrected.status, 'awaiting_buyer');
  assert.equal(corrected.responseSnapshot[0].unitPrice, '3.10');
  assert.equal((await revision2.reload()).responseSnapshot[0].unitPrice, '2.10');
  assert.equal((await reroute()).id, revision3.id);

  const lifecycleOrder = await makeOrder(2);
  const lifecycleItems = await OrderItem.findAll({ where: { orderId: lifecycleOrder.id }, order: [['id', 'ASC']] });
  const list = await ProcurementList.create({ createdByUserId: buyer.id });
  await ProcurementListItem.create({ procurementListId: list.id, productId: products[0].id, requestedQuantity: 10, orderItemId: lifecycleItems[0].id, addedByUserId: buyer.id });
  await ProductLifecyclePurchase.create({ productId: products[0].id, supplierId: suppliers[0].id, orderId: lifecycleOrder.id, orderItemId: lifecycleItems[0].id, quantity: 10, purchasePrice: '2.10', purchasedAt: new Date(), purchasedBy: buyer.id });
  const lifecycleRequest = await publishSupplierRequest({ orderId: lifecycleOrder.id, actorId: buyer.id });
  await submitSupplierResponse({ orderId: lifecycleOrder.id, requestId: lifecycleRequest.id, supplierId: suppliers[0].id, supplierAccountId: account.id,
    items: lifecycleItems.map((item, index) => ({ orderItemId: item.id, availability: index === 0 ? 'unavailable' : 'available', quantity: index === 0 ? 0 : 10, unitPrice: '2.10' })) });
  await decideSupplierResponse({ orderId: lifecycleOrder.id, requestId: lifecycleRequest.id, actorId: buyer.id, action: 'accept' });
  assert.equal(await ProductLifecyclePurchase.count({ where: { orderId: lifecycleOrder.id } }), 0);
  assert.equal((await ProcurementListItem.findOne({ where: { procurementListId: list.id } })).orderItemId, null);
  const linkSupplier = await Supplier.create({ name: 'Поставщик по ссылке', address: 'Тестовый ряд', phone: '77000000001', whatsapp: '77000000001' });
  const linkOrder = await Order.create({ orderNumber: 'LINK-TEST', supplierId: linkSupplier.id, createdBy: buyer.id, totalAmount: '21.00' });
  await OrderItem.create({ orderId: linkOrder.id, productId: products[0].id, quantity: 10, priceAtPurchase: '2.10', totalPrice: '21.00' });
  process.env.CLIENT_URL = 'invalid-url';
  await http(`/orders/${linkOrder.id}/send-whatsapp`, { method: 'POST', body: {}, status: 500 });
  assert.equal(await SupplierOrderRequest.count({ where: { orderId: linkOrder.id } }), 0);
  assert.equal(await SupplierPortalAccount.count({ where: { supplierId: linkSupplier.id } }), 0);
  assert.equal((await linkOrder.reload()).status, 'Создана');
  process.env.CLIENT_URL = 'https://crm.example.test';
  const sent = await http(`/orders/${linkOrder.id}/send-whatsapp`, { method: 'POST', body: { customMessage: 'Тестовый текст сообщения' } });
  assert.ok(sent.portalAccessUrl, 'WhatsApp message must include a passwordless supplier URL');
  assert.ok(sent.message.startsWith('Тестовый текст сообщения'));
  assert.ok(sent.message.includes(sent.portalAccessUrl));
  assert.equal(new URL(sent.deepLink).searchParams.get('text'), sent.message);
  const linkAccount = await SupplierPortalAccount.findOne({ where: { supplierId: linkSupplier.id } });
  assert.equal(linkAccount.login, null);
  assert.equal(linkAccount.passwordHash, null);
  const link = new URL(sent.portalAccessUrl);
  const fragment = new URLSearchParams(link.hash.slice(1));
  assert.equal(fragment.get('order'), String(linkOrder.id));
  const linkSession = await http('/supplier-portal/auth/link', { method: 'POST', body: { key: fragment.get('key') } });
  assert.equal(jwt.decode(linkSession.token).exp, undefined);
  assert.equal((await http(`/supplier-portal/orders/${linkOrder.id}`, { token: linkSession.token })).requests.length, 1);
  await http(`/supplier-portal/orders/${order.id}`, { token: linkSession.token, status: 404 });
  await http('/orders', { token: linkSession.token, status: 401 });
  const resent = await http(`/orders/${linkOrder.id}/send-whatsapp`, { method: 'POST', body: {} });
  assert.equal(resent.portalAccessUrl, sent.portalAccessUrl);
  assert.equal(await SupplierOrderRequest.count({ where: { orderId: linkOrder.id } }), 1);
  assert.equal((await http(`/orders/${linkOrder.id}/supplier-requests`)).accessUrl, sent.portalAccessUrl);
  await http(`/orders/${linkOrder.id}/supplier-requests`, { token: collectorToken, status: 403 });
  await suppliers[1].update({ whatsapp: '77000000022' });
  const raceOrder = await Order.create({ orderNumber: 'LINK-RACE', supplierId: linkSupplier.id, createdBy: buyer.id, totalAmount: '21.00' });
  await OrderItem.create({ orderId: raceOrder.id, productId: products[0].id, quantity: 10, priceAtPurchase: '2.10', totalPrice: '21.00' });
  const originalFindOne = Order.findOne;
  let raceEdited = false;
  Order.findOne = async function (options) {
    const result = await originalFindOne.call(this, options);
    if (!raceEdited && !options.transaction && Number(options.where?.id) === raceOrder.id && options.include?.some((include) => include.as === 'items')) {
      raceEdited = true;
      await Order.update({ supplierId: suppliers[1].id, totalAmount: '6.30' }, { where: { id: raceOrder.id } });
      await OrderItem.update({ productId: products[1].id, quantity: 3, totalPrice: '6.30' }, { where: { orderId: raceOrder.id } });
    }
    return result;
  };
  let raceSent;
  try { raceSent = await http(`/orders/${raceOrder.id}/send-whatsapp`, { method: 'POST', body: {} }); }
  finally { Order.findOne = originalFindOne; }
  assert.equal(raceEdited, true);
  assert.ok(raceSent.message.includes(`Это ${buyer.name}`));
  assert.ok((await http(`/orders/${raceOrder.id}`)).statusHistory.some((entry) =>
    entry.changedBy === buyer.id && entry.comment === 'Подготовлено к отправке в WhatsApp'));
  assert.equal(new URL(raceSent.deepLink).pathname.replace(/\D/g, ''), '77000000022');
  assert.ok(raceSent.message.includes(products[1].name));
  assert.equal(raceSent.message.includes(products[0].name), false);
  const raceKey = new URLSearchParams(new URL(raceSent.portalAccessUrl).hash.slice(1)).get('key');
  assert.equal(jwt.decode(raceKey).supplierId, suppliers[1].id);
  await http(`/orders/${linkOrder.id}/whatsapp-message`, { token: collectorToken, status: 403 });
  const linkRequest = await SupplierOrderRequest.findOne({ where: { orderId: linkOrder.id } });
  await http(`/supplier-portal/orders/${linkOrder.id}/responses`, { token: linkSession.token, method: 'POST', body: {
    requestId: linkRequest.id, items: linkRequest.requestSnapshot.items.map((item) => ({ orderItemId: item.orderItemId, availability: 'available', quantity: item.quantity, unitPrice: item.unitPrice })),
  } });
  await http(`/orders/${linkOrder.id}/send-whatsapp`, { method: 'POST', body: {}, status: 409 });
  assert.equal((await linkRequest.reload()).status, 'awaiting_buyer');
  await assert.rejects(passwordlessMigration.down(sequelize.getQueryInterface()), /существуют кабинеты/);
  await http(`/suppliers/${suppliers[0].id}/portal-account`, { method: 'PUT', token: adminToken, body: { login: 'supplier-a', password: 'newpassword123', isActive: true } });
  await http('/supplier-portal/me', { token: supplierSession.token, status: 401 });
  await http(`/suppliers/${suppliers[0].id}/portal-account`, { method: 'PUT', token: adminToken, body: { login: 'supplier-a', isActive: false } });
  await http('/supplier-portal/auth/login', { method: 'POST', body: { login: 'supplier-a', password: 'newpassword123' }, status: 401 });
  const searchPath = '/collector/supplier-search';
  const searchProduct = products[5];
  const need = await http('/procurement-lists/current/items', { method: 'POST', body: {
    productId: searchProduct.id, requestedQuantity: 4,
  }, status: 201 });
  assert.equal((await http(searchPath)).counts.urgent, 0);
  await http(searchPath, { method: 'POST', token: collectorToken, body: { productId: searchProduct.id }, status: 403 });
  const createSearch = (body) => http(searchPath, { method: 'POST', body });
  const searches = await Promise.all([1, 2].map(() => createSearch({ productId: searchProduct.id })));
  assert.equal(searches[0].id, searches[1].id);
  assert.equal((await http(searchPath + '?priority=regular')).counts.regular, 1);
  const needItem = need.list.items.find((item) => item.productId === searchProduct.id);
  await http(searchPath, { method: 'POST', token: collectorToken,
    body: { productId: searchProduct.id, procurementListItemId: needItem.id }, status: 403 });
  const search = await createSearch({ productId: searchProduct.id, procurementListItemId: needItem.id });
  assert.equal(search.id, searches[0].id);
  assert.ok(search.promotedAt);
  assert.equal(search.createdAt, searches[0].createdAt);
  assert.equal((await http(searchPath + '?priority=urgent')).counts.urgent, 1);
  const market = await Market.create({ name: 'Тестовый рынок', address: 'Тестовый адрес' });
  const sector = await Sector.create({ marketId: market.id, name: 'Цоколь', code: 'TEST', productType: 'Крепёж' });
  await ProductAsset.create({ productId: searchProduct.id, assetType: 'slide_jpg', filePath: '/uploads/test-slide.jpg' });
  const taskPath = searchPath + '/' + search.id;
  const collectorSearch = await http(taskPath, { token: collectorToken });
  assert.ok(collectorSearch.images.includes('/uploads/test-slide.jpg'));
  assert.equal(collectorSearch.lastPurchase, undefined);
  assert.ok((await http(taskPath)).lastPurchase?.price != null);
  const offer = { name: 'Новый поставщик', phone: '+7 (701) 123-45-67', marketId: market.id, sectorId: sector.id,
    row: '12', container: '17', price: '275.50' };
  const saveOffer = (body) => http(taskPath + '/suppliers', { method: 'POST', token: collectorToken, body });
  const saved = await saveOffer(offer);
  assert.equal(saved.supplier.address.includes(sector.name), true);
  await http(taskPath + '/suppliers', { method: 'POST', token: collectorToken, body: { ...offer, phone: '87011234567' }, status: 409 });
  const nextSupplier = await saveOffer({ ...offer, name: 'Второй поставщик', phone: '+77011234568', price: '300.00' });
  assert.notEqual(saved.supplier.id, nextSupplier.supplier.id);
  assert.equal((await http(taskPath)).closedAt, null);
  const buy = { supplierId: saved.supplier.id, quantity: 4, price: '280.00' };
  await http(taskPath + '/purchase', { method: 'POST', token: collectorToken, body: buy, status: 403 });
  const [purchaseA, purchaseB] = await Promise.all([1, 2].map(() => http(taskPath + '/purchase', { method: 'POST', body: buy })));
  assert.equal(purchaseA.order.id, purchaseB.order.id);
  assert.equal((await Order.findByPk(purchaseA.order.id)).status, 'Создана');
  const purchased = await OrderItem.findOne({ where: { orderId: purchaseA.order.id } });
  assert.equal((await ProcurementListItem.findByPk(needItem.id)).orderItemId, purchased.id);
  assert.equal((await ProductSupplier.findOne({ where: { productId: searchProduct.id, supplierId: saved.supplier.id } })).supplierPrice, '280.00');
  assert.equal((await http(taskPath)).closedAt, null);
  await http(taskPath + '/close', { method: 'POST', token: collectorToken, status: 403 });
  await http(taskPath + '/close', { method: 'POST' });
  assert.equal((await http(searchPath + '?priority=urgent')).counts.urgent, 0);
  assert.ok((await http(searchPath + '?priority=urgent&closed=true')).tasks.find((task) => task.id === search.id)?.closedAt);
  const fromResponse = await createSearch(reportedUnavailable);
  assert.ok(fromResponse.promotedAt);
  assert.equal((await http(searchPath + '/' + fromResponse.id)).requestedQuantity, unavailableItem.quantity);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Qyzylorda', dateStyle: 'short' }).format(new Date());
  const cashOrder = await Order.create({
    orderNumber: 'COLLECTOR-CASH', supplierId: suppliers[0].id, createdBy: buyer.id,
    status: 'Подтверждена', totalAmount: '1000.00',
  });
  await http(`/orders/${cashOrder.id}/payment`, { method: 'PATCH', body: { amount: 300 } });
  const cashAssignment = await http(`/orders/${cashOrder.id}/assign-collector`, {
    method: 'POST', body: { collectorId: otherCollector.id },
  });
  const cashAssignmentPath = `/collector/tasks/${cashAssignment.task.id}`;
  const paymentPath = cashAssignmentPath + '/payment';
  const pay = (status = 200, token = otherCollectorToken, expectedAmount = 700) => http(paymentPath, {
    method: 'POST', token, body: { expectedAmount }, status,
  });
  const cashPath = '/collector/cash';
  const movement = { day, collectorId: otherCollector.id, type: 'issue', amount: '1000.00',
    requestId: '5700d7b2-3180-4b7f-90b7-12ac560a2ad6' };
  await http(cashPath, { method: 'POST', body: movement, token: otherCollectorToken, status: 403 });
  await http(cashPath, { method: 'POST', body: movement });
  await http(cashPath, { method: 'POST', body: movement });
  await pay(409);
  await http(cashAssignmentPath + '/start', { method: 'PUT', token: otherCollectorToken });
  await pay(403, buyerToken);
  await pay(404, collectorToken);
  await pay(409, otherCollectorToken, 699);
  const receipts = await Promise.all([pay(), pay()]);
  assert.equal(receipts[0].paymentId, receipts[1].paymentId);
  await http(cashAssignmentPath + '/complete', { method: 'PUT', token: otherCollectorToken, body: {} });
  const consignmentOrder = await Order.create({
    orderNumber: 'COLLECTOR-CONSIGNMENT', supplierId: suppliers[0].id, createdBy: buyer.id,
    status: 'Подтверждена', settlementType: 'consignment', totalAmount: '400.00',
  });
  const consignmentAssignment = await http(`/orders/${consignmentOrder.id}/assign-collector`, {
    method: 'POST', body: { collectorId: otherCollector.id },
  });
  const consignmentPath = `/collector/tasks/${consignmentAssignment.task.id}`;
  await http(consignmentPath + '/start', { method: 'PUT', token: otherCollectorToken });
  await http(consignmentPath + '/payment', { method: 'POST', token: otherCollectorToken, body: { expectedAmount: 400 }, status: 409 });
  await http(cashPath, { method: 'POST', body: { ...movement, type: 'return', amount: '100.00',
    requestId: '1354d4c5-bd26-4b24-8ca9-12ac560a2ad6' } });
  const cashSummary = await http(`${cashPath}?day=${day}&collectorId=${otherCollector.id}`);
  assert.deepEqual(cashSummary.totals, {
    purchases: 1400, plannedCash: 700, remainingAtPickup: 0, consignmentOutstanding: 400,
    issued: 1000, paid: 700, returned: 100, balance: 200,
  });
  const priorDay = '2026-11-20';
  await http(cashPath, { method: 'POST', body: { ...movement, day: priorDay, amount: '200',
    requestId: '1354d4c5-bd26-4b24-8ca9-12ac560a2ad7' } });
  assert.equal((await http(`${cashPath}?day=${priorDay}&collectorId=${otherCollector.id}`)).totals.balance, 200);
  const unavailableOrder = await makeOrder(1);
  const [unavailableLine] = await OrderItem.findAll({ where: { orderId: unavailableOrder.id } });
  const unavailableProduct = await Product.create({ name: 'Товар полного отказа', article: 'PORTAL-NO-STOCK', costPrice: 2.1, sellingPrice: 5 });
  await unavailableLine.update({ productId: unavailableProduct.id });
  const [unavailableList] = await ProcurementList.findOrCreate({ where: { status: 'open' }, defaults: { createdByUserId: buyer.id } });
  const unavailableNeed = await ProcurementListItem.create({
    procurementListId: unavailableList.id, productId: unavailableLine.productId,
    requestedQuantity: unavailableLine.quantity, orderItemId: unavailableLine.id, addedByUserId: buyer.id,
    selectedSupplierId: suppliers[0].id, purchasePrice: '2.10',
  });
  const activeAccount = await SupplierPortalAccount.findOne({ where: { supplierId: suppliers[0].id } });
  await activeAccount.update({ isActive: true });
  const unavailableRequest = await publishSupplierRequest({ orderId: unavailableOrder.id, actorId: buyer.id });
  const decisionPath = `/orders/${unavailableOrder.id}/supplier-requests/${unavailableRequest.id}/decision`;
  const cancellation = { action: 'cancel_unavailable' };
  await http(decisionPath, { method: 'POST', body: cancellation, status: 409 });
  await submitSupplierResponse({
    orderId: unavailableOrder.id, requestId: unavailableRequest.id, supplierId: suppliers[0].id, supplierAccountId: activeAccount.id,
    items: [{ orderItemId: unavailableLine.id, availability: 'unavailable', quantity: 0, comment: 'Распродано' }],
  });
  const unavailableOrdersPath = '/orders?search=' + encodeURIComponent(unavailableOrder.orderNumber);
  const pendingOrder = (await http(unavailableOrdersPath)).orders.find((item) => item.id === unavailableOrder.id);
  assert.equal(pendingOrder.status, 'Отправлена поставщику');
  assert.equal(pendingOrder.hasPendingSupplierResponse, true);
  const overviewPath = '/analytics/procurement-overview';
  const activityPath = '/analytics/crm-activity';
  await http(overviewPath, { token: collectorToken, status: 403 });
  await http(activityPath, { token: collectorToken, status: 403 });
  await http(activityPath + '?period=14', { status: 400 });
  await http('/orders?queue=received-today', { token: warehouseToken, status: 403 });
  const beforeOverview = await http(overviewPath);
  const [activityBefore] = await http(activityPath + '?period=1', { token: adminToken });
  const waitingOrder = await makeOrder(1);
  await waitingOrder.update({ status: 'Отправлена поставщику' });
  const receivedOrder = await makeOrder(1);
  await receivedOrder.update({ status: 'Закрыта' });
  const dayStart = new Date(`${day}T00:00:00+05:00`);
  await WarehouseReceipt.bulkCreate([
    { orderId: receivedOrder.id, receivedBy: admin.id, receivedAt: dayStart },
    { orderId: receivedOrder.id, receivedBy: admin.id, receivedAt: dayStart, receiptType: 'partial' },
    { orderId: waitingOrder.id, receivedBy: admin.id, receivedAt: new Date(dayStart.getTime() - 1) },
  ]);
  await Payment.bulkCreate([
    { supplierId: suppliers[0].id, amount: 525.25, paymentMethod: 'Перевод', createdBy: buyer.id, paymentDate: dayStart },
    { supplierId: suppliers[0].id, amount: 990.10, createdBy: buyer.id, paymentDate: new Date(dayStart.getTime() - 1) },
  ]);
  const work = await EmployeeTask.bulkCreate([
    { title: 'Задача закупщика', assignedToUserId: buyer.id },
    { title: 'Задача склада', assignedToUserId: warehouseOperator.id },
  ].map((row) => ({ ...row, status: 'done', createdByUserId: admin.id, completedAt: dayStart })));
  await EmployeeTaskAssignee.bulkCreate(work.map((task) => ({
    taskId: task.id, userId: task.assignedToUserId, role: 'primary',
  })));
  await Product.create({ name: 'Запущенная карточка', article: 'OVERVIEW-LAUNCHED',
    costPrice: 2.1, sellingPrice: 5, lifecycleStartedAt: dayStart, lifecycleCompletedAt: dayStart, lifecycleStatus: 'in_sale' });
  const overview = await http(overviewPath);
  assert.equal(overview.day, day);
  assert.equal(overview.awaitingSupplier, beforeOverview.awaitingSupplier + 1);
  assert.equal(overview.receivedToday, beforeOverview.receivedToday + 1);
  assert.equal(overview.paidToSuppliers, beforeOverview.paidToSuppliers + 525.25);
  const waiting = await http('/orders?queue=awaiting-supplier&limit=100');
  assert.equal(waiting.pagination.total, overview.awaitingSupplier);
  assert.ok(waiting.orders.some(({ id }) => id === waitingOrder.id));
  assert.ok(!waiting.orders.some(({ id }) => id === unavailableOrder.id));
  const received = await http('/orders?queue=received-today&limit=100');
  assert.equal(received.pagination.total, overview.receivedToday);
  assert.ok(received.orders.some(({ id }) => id === receivedOrder.id));
  assert.ok(!received.orders.some(({ id }) => id === waitingOrder.id));
  const activity = await http(activityPath + '?period=7', { token: adminToken });
  assert.equal(activity.length, 7);
  assert.equal(activity.at(-1).day, day);
  assert.equal(activity.at(-1).orders, activityBefore.orders + 2);
  assert.equal(activity.at(-1).receipts, activityBefore.receipts + 1);
  assert.equal(activity.at(-1).payments, activityBefore.payments + 525.25);
  assert.equal(activity.at(-1).tasks, activityBefore.tasks + 2);
  assert.equal(activity.at(-1).launches, activityBefore.launches + 1);
  const buyerActivity = await http(activityPath + '?period=30');
  assert.equal(buyerActivity.length, 30);
  assert.equal(buyerActivity.at(-1).tasks, 1);
  assert.equal(buyerActivity.at(-1).launches, undefined);
  await http(decisionPath, { method: 'POST', body: cancellation, token: collectorToken, status: 403 });
  await Promise.all([1, 2].map(() => http(decisionPath, { method: 'POST', body: cancellation })));
  assert.equal((await unavailableOrder.reload()).status, 'Отменена');
  assert.equal(Number(unavailableOrder.totalAmount), 0);
  assert.equal((await unavailableNeed.reload()).orderItemId, null);
  assert.equal(unavailableNeed.selectedSupplierId, null);
  assert.equal(unavailableNeed.purchasePrice, null);
  assert.equal(unavailableNeed.requestedQuantity, unavailableLine.quantity);
  assert.equal(await OrderItem.count({ where: { orderId: unavailableOrder.id } }), 1);
  assert.equal((await unavailableRequest.reload()).status, 'cancelled');
  const cancelledOrder = (await http(unavailableOrdersPath)).orders.find((item) => item.id === unavailableOrder.id);
  assert.equal(cancelledOrder.hasPendingSupplierResponse, false);
  assert.equal(unavailableRequest.responseSnapshot[0].comment, 'Распродано');
  assert.equal(unavailableRequest.decisionHistory.filter(({ action }) => action === cancellation.action).length, 1);
  const newSearch = await createSearch({
    productId: unavailableLine.productId, supplierRequestId: unavailableRequest.id, orderItemId: unavailableLine.id,
  });
  assert.ok(newSearch.promotedAt);
  const currentSupplier = await http('/supplier-portal/auth/login', { method: 'POST', body: { login: 'supplier-a', password: 'newpassword123' } });
  const statsPath = `/suppliers/${suppliers[0].id}/approval-stats?dateFrom=2020-01-01&dateTo=2099-12-31`;
  await http(statsPath, { token: collectorToken, status: 403 });
  const countsBeforeManual = await http(statsPath);
  const manualOrder = await makeOrder(2);
  const manualPath = `/orders/${manualOrder.id}/supplier-manual`;
  await http(manualPath, { token: collectorToken, status: 403 });
  const { basis, snapshot } = await http(manualPath);
  const manualFields = { basis, reason: 'Согласовано по телефону', items: [
    { orderItemId: snapshot.items[0].orderItemId, availability: 'replacement', quantity: 12, unitPrice: '3.50', replacementDescription: 'Подтверждённая замена' },
    { orderItemId: snapshot.items[1].orderItemId, availability: 'unavailable', quantity: 0 },
  ], replacements: { [snapshot.items[0].orderItemId]: { productId: products[5].id, productVariationId: variation.id } } };
  const [manual, retry] = await Promise.all([1, 2].map(() => http(manualPath, { method: 'POST', body: manualFields })));
  assert.equal(manual.id, retry.id);
  assert.equal(manual.status, 'manual_internal');
  assert.equal(manual.decisionHistory[0].actorId, buyer.id);
  assert.equal(manual.decisionReason, manualFields.reason);
  const countsAfterManual = await http(statsPath);
  assert.equal(countsAfterManual.manual, countsBeforeManual.manual + 1);
  assert.equal(countsAfterManual.portal, countsBeforeManual.portal);
  assert.deepEqual(await http(`/suppliers/${suppliers[0].id}/approval-stats?dateFrom=2001-01-01&dateTo=2001-01-01`), { manual: 0, portal: 0 });
  assert.equal((await manualOrder.reload()).status, 'Частично подтверждена');
  assert.equal(manualOrder.totalAmount, '42.00');
  assert.equal((await OrderItem.findOne({ where: { orderId: manualOrder.id } })).productVariationId, variation.id);
  await http(`/supplier-portal/orders/${manualOrder.id}`, { token: currentSupplier.token, status: 404 });
  await http(`/orders/${manualOrder.id}/assign-collector`, { method: 'POST', body: { collectorId: collector.id } });

  const directDelivery = await makeOrder(1);
  await directDelivery.update({ status: 'Подтверждена' });
  const pendingWarehousePath = '/warehouse/pending-receipts';
  const transferToWarehouse = {
    status: 'Доставка', expectedStatus: 'Подтверждена', comment: 'Передана на склад без сборщика',
  };
  const directDeliveryPath = `/orders/${directDelivery.id}`;
  assert.equal((await http(pendingWarehousePath, { token: warehouseToken })).orders.some(({ id }) => id === directDelivery.id), false);
  const directStockBefore = Number((await products[0].reload()).currentStock);
  const transferred = await http(directDeliveryPath + '/status', { method: 'PATCH', body: transferToWarehouse });
  assert.equal(transferred.order.status, 'Доставка');
  assert.equal(transferred.statusHistory.comment, transferToWarehouse.comment);
  await http(directDeliveryPath + '/assign-collector', {
    method: 'POST', body: { collectorId: collector.id, expectedStatus: 'Подтверждена' }, status: 409,
  });
  assert.equal(await CollectorTask.count({ where: { orderId: directDelivery.id } }), 0);
  assert.equal(Number((await products[0].reload()).currentStock), directStockBefore);
  const warehouseQueue = await http(pendingWarehousePath, { token: warehouseToken });
  const deliveredItem = warehouseQueue.orders.find(({ id }) => id === directDelivery.id).items[0];
  await http(`/warehouse/receive/${directDelivery.id}`, { method: 'POST', token: warehouseToken, body: {
    items: [{ orderItemId: deliveredItem.id, productId: deliveredItem.productId, expectedQuantity: 10, receivedQuantity: 9 }],
    payment: null,
  } });
  assert.equal((await directDelivery.reload()).status, 'Принята на складе');
  assert.equal(directDelivery.paidAmount, '0.00');
  assert.equal(Number((await products[0].reload()).currentStock), directStockBefore + 9);
  assert.equal((await http(pendingWarehousePath, { token: warehouseToken })).orders.some(({ id }) => id === directDelivery.id), false);

  const assignedDelivery = await makeOrder(1);
  await assignedDelivery.update({ status: 'Подтверждена' });
  await http(`/orders/${assignedDelivery.id}/assign-collector`, {
    method: 'POST', body: { collectorId: collector.id, expectedStatus: 'Подтверждена' },
  });
  await http(`/orders/${assignedDelivery.id}/status`, { method: 'PATCH', body: transferToWarehouse, status: 409 });
  assert.equal((await assignedDelivery.reload()).status, 'В сборе');

  const lateOrder = await makeOrder(1);
  const lateRequest = await publishSupplierRequest({ orderId: lateOrder.id, actorId: buyer.id });
  const latePath = `/orders/${lateOrder.id}/supplier-manual`;
  const lateDraft = await http(latePath);
  const lateItemId = lateDraft.snapshot.items[0].orderItemId;
  const lateResponse = [{ orderItemId: lateItemId, availability: 'available', quantity: 2, unitPrice: '2.50' }];
  await http(latePath, { method: 'POST', body: { basis: 'stale', reason: 'WhatsApp', items: lateResponse }, status: 409 });
  await http(latePath, { method: 'POST', body: { basis: lateDraft.basis, reason: 'WhatsApp', items: lateResponse } });
  const lateAssignment = await http(`/orders/${lateOrder.id}/assign-collector`, { method: 'POST', body: { collectorId: collector.id } });
  await http(`/supplier-portal/orders/${lateOrder.id}/responses`, {
    method: 'POST', token: currentSupplier.token, body: { requestId: lateRequest.id, items: [{ ...lateResponse[0], quantity: 9, unitPrice: '2.25' }] },
  });
  assert.equal((await lateRequest.reload()).status, 'manual_review');
  const lateNotice = (await http(inboxPath)).find((entry) => entry.requestId === lateRequest.id);
  assert.equal(lateNotice.status, 'manual_review');
  assert.deepEqual(lateNotice.priceChanges, [{ name: products[0].name, from: '2.50', to: '2.25' }]);
  assert.equal((await OrderItem.findByPk(lateItemId)).quantity, 2);
  assert.equal((await OrderItem.findByPk(lateItemId)).priceAtPurchase, '2.50');
  assert.equal((await lateOrder.reload()).status, 'В сборе');
  await http(`/orders/${lateOrder.id}/supplier-requests/${lateRequest.id}/decision`, { method: 'POST', body: { action: 'ack_manual', reason: 'Оставить согласованные 2 штуки' } });
  assert.equal((await lateRequest.reload()).status, 'manual');
  assert.equal((await http(inboxPath)).some((entry) => entry.requestId === lateRequest.id), false);
  assert.equal(lateRequest.responseSnapshot[0].quantity, 9);
  const supplierLate = await http(`/supplier-portal/orders/${lateOrder.id}`, { token: currentSupplier.token });
  assert.equal(supplierLate.requests[0].decisionReason, null);
  assert.equal(supplierLate.requests[0].acceptedSnapshot.manualInput, undefined);
  const lateTaskPath = `/collector/tasks/${lateAssignment.task.id}`;
  const stockBeforeLateReceipt = Number((await products[0].reload()).currentStock);
  await http(lateTaskPath + '/start', { method: 'PUT', token: collectorToken, body: {} });
  await http(lateTaskPath + '/complete', { method: 'PUT', token: collectorToken, body: {} });
  assert.equal(Number((await products[0].reload()).currentStock), stockBeforeLateReceipt);
  await http(`/warehouse/receive/${lateOrder.id}`, { method: 'POST', token: warehouseToken, body: {
    items: [{ orderItemId: lateItemId, productId: products[0].id, expectedQuantity: 2, receivedQuantity: 2 }],
  } });
  assert.equal(Number((await products[0].reload()).currentStock), stockBeforeLateReceipt + 2);
  const listCollector = await User.create({ name: 'Сборщик списка', email: 'list-collector@example.test', password: 'test123456', role: 'collector' });
  const listToken = jwt.sign({ id: listCollector.id }, process.env.JWT_SECRET);
  const listOrders = [];
  for (let index = 0; index < 22; index++) listOrders.push(await makeOrder(1));
  const listTasks = await CollectorTask.bulkCreate(listOrders.map(({ id }, index) => ({
    orderId: id,
    assignedTo: listCollector.id,
    assignedBy: buyer.id,
    status: index === 0 ? 'in_progress' : 'pending',
  })));
  const pagedList = await http('/collector/tasks?bucket=active', { token: listToken });
  assert.equal(pagedList.tasks.length, 20);
  assert.deepEqual(pagedList.pagination, { total: 22, page: 1, pages: 2, limit: 20 });
  const fullList = await http('/collector/tasks?bucket=active&all=true', { token: listToken });
  assert.deepEqual(fullList.tasks.map(({ id }) => id), listTasks.map(({ id }) => id));
  assert.equal(fullList.pagination, undefined);
  assert.deepEqual(fullList.stats, { pending: 21, inProgress: 1, completed: 0 });
  assert.equal(fullList.tasks[0].order.supplier.id, suppliers[0].id);
  assert.equal(fullList.tasks[0].order.items[0].quantity, 10);
  assert.equal(fullList.tasks[0].order.items[0].priceAtPurchase, undefined);
  assert.deepEqual((await http('/collector/tasks?bucket=completed&all=true', { token: listToken })).tasks, []);

  const photoOrder = await makeOrder(1);
  const photoRequest = await publishSupplierRequest({ orderId: photoOrder.id, actorId: buyer.id });
  const [{ orderItemId }] = photoRequest.requestSnapshot.items;
  const photoPayload = { requestId: photoRequest.id, items: [{
    orderItemId, availability: 'replacement', quantity: 10, unitPrice: '2.10', replacementDescription: 'Хомут с фото',
  }], photoItemIds: [orderItemId] };
  const photoEndpoint = `${base}/supplier-portal/orders/${photoOrder.id}/responses`;
  const imagePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/QZQAAAAASUVORK5CYII=', 'base64');
  const sendPhoto = (bytes, token = currentSupplier.token) => {
    const form = new FormData();
    form.append('payload', JSON.stringify(photoPayload));
    form.append('photos', new Blob([bytes], { type: 'image/png' }), 'photo.png');
    return fetch(photoEndpoint, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  };
  const { readdirSync } = require('node:fs');
  const { uploadsDir } = require('../middleware/upload');
  const storedPhotos = () => readdirSync(uploadsDir).filter((name) => name.startsWith('supplier-response-')).length;
  const photoCount = storedPhotos();
  assert.equal((await sendPhoto(Buffer.from('wrong file'))).status, 400);
  assert.equal((await sendPhoto(imagePng, supplierB.token)).status, 404);
  assert.equal(storedPhotos(), photoCount);
  const firstPhoto = await sendPhoto(imagePng);
  assert.equal(firstPhoto.status, 200);
  const savedPhoto = (await firstPhoto.json()).data.responseSnapshot[0].replacementPhoto.url;
  assert.match(savedPhoto, /^\/uploads\/supplier-response-.*\.png$/);
  const replayedPhoto = await sendPhoto(imagePng);
  assert.equal(replayedPhoto.status, 200);
  assert.equal((await replayedPhoto.json()).data.responseSnapshot[0].replacementPhoto.url, savedPhoto);
  assert.equal(storedPhotos(), photoCount + 1);

  const photoCorrection = await decideSupplierResponse({
    orderId: photoOrder.id, requestId: photoRequest.id, actorId: buyer.id, action: 'reject', reason: 'Исправьте цену аналога',
  });
  const correctedPhoto = await http(`/supplier-portal/orders/${photoOrder.id}/responses`, {
    token: currentSupplier.token, method: 'POST', body: {
      requestId: photoCorrection.id,
      items: [{ ...photoPayload.items[0], unitPrice: '2.50', retainReplacementPhoto: true }],
    },
  });
  assert.equal(correctedPhoto.responseSnapshot[0].replacementPhoto.url, savedPhoto);
  assert.equal(storedPhotos(), photoCount + 1);

  const quoteProducts = await Product.bulkCreate(Array.from({ length: 21 }, (_, index) => ({
    name: `Товар запроса ${index + 1}`, article: `PRICE-REQUEST-${index + 1}`, costPrice: 5, sellingPrice: 12,
  })));
  const quoteIds = quoteProducts.map(({ id }) => id);
  const quotePath = `/suppliers/${suppliers[0].id}/price-requests`;
  const orderCountBeforeQuote = await Order.count();
  await http(quotePath, { method: 'POST', token: collectorToken, body: { productIds: quoteIds.slice(0, 20) }, status: 403 });
  await http(quotePath, { method: 'POST', body: { productIds: [quoteIds[0], quoteIds[0]] }, status: 400 });
  const quote = await http(quotePath, { method: 'POST', body: { productIds: quoteIds.slice(0, 20) } });
  assert.equal(quote.status, 'awaiting_supplier');
  assert.equal(new URLSearchParams(new URL(quote.accessUrl).hash.slice(1)).get('priceRequest'), String(quote.id));
  const portalQuotePath = `/supplier-portal/price-requests/${quote.id}`;
  await http(portalQuotePath, { token: supplierB.token, status: 404 });
  const portalQuote = await http(portalQuotePath, { token: currentSupplier.token });
  assert.deepEqual(Object.keys(portalQuote.items[0]).sort(), ['article', 'image', 'name', 'productId']);
  assert.equal((await http('/supplier-portal/price-requests', { token: currentSupplier.token })).requests[0].id, quote.id);
  await http(quotePath + '/' + quote.id + '/approve', { method: 'POST', body: { selections: [] }, status: 409 });
  const quoteOffer = quoteIds.slice(0, 18).map((productId, index) => ({
    productId, kind: index === 0 ? 'replacement' : 'price', description: index === 0 ? 'Аналог по размеру' : '', price: '8.50',
  }));
  const quoteForm = new FormData();
  quoteForm.append('payload', JSON.stringify({ items: quoteOffer, photoItemIds: [quoteIds[0]] }));
  quoteForm.append('photos', new Blob([imagePng], { type: 'image/png' }), 'alternative.png');
  const quoteResponse = await fetch(base + portalQuotePath + '/response', {
    method: 'POST', headers: { Authorization: `Bearer ${currentSupplier.token}` }, body: quoteForm,
  });
  assert.equal(quoteResponse.status, 200);
  assert.match((await quoteResponse.json()).data.response[0].replacementPhoto.url, /^\/uploads\//);
  const quoteLinks = () => ProductSupplier.findAll({ where: { productId: quoteIds, supplierId: suppliers[0].id }, order: [['productId', 'ASC']] });
  assert.equal((await quoteLinks()).length, 0);
  const approvals = quoteOffer.map(({ productId }, index) => ({ productId, ...(index === 0 && { replacementProductId: quoteIds[20] }) }));
  const reviewed = await http(quotePath + '/' + quote.id + '/approve', { method: 'POST', body: { selections: approvals } });
  assert.equal(reviewed.status, 'reviewed');
  const savedLinks = await quoteLinks();
  assert.deepEqual(savedLinks.map(({ productId }) => productId), [...quoteIds.slice(1, 18), quoteIds[20]]);
  assert.ok(savedLinks.every(({ supplierPrice }) => supplierPrice === '8.50'));
  await http(quotePath + '/' + quote.id + '/approve', { method: 'POST', body: { selections: approvals }, status: 409 });
  assert.equal(await Order.count(), orderCountBeforeQuote);

  const staleManualOrder = await makeOrder(1);
  const staleManualPath = `/orders/${staleManualOrder.id}/supplier-manual`;
  const privateDraft = await http(staleManualPath);
  const privateLine = await OrderItem.findByPk(privateDraft.snapshot.items[0].orderItemId);
  await privateLine.update({ quantity: 8 });
  await http(staleManualPath, { method: 'POST', status: 409, body: {
    basis: privateDraft.basis, reason: 'Устаревшая форма', items: [{ ...lateResponse[0], orderItemId: privateLine.id }],
  } });
  const updatedDraft = await http(staleManualPath);
  const privateResult = await http(staleManualPath, { method: 'POST', body: {
    basis: updatedDraft.basis, reason: 'Телефон', items: [{ ...lateResponse[0], orderItemId: privateLine.id, quantity: 8 }],
  } });
  await http(`/orders/${staleManualOrder.id}/supplier-requests/${privateResult.id}/decision`, { method: 'POST', body: { action: 'withdraw', reason: 'Новая сверка' } });
  await http(`/supplier-portal/orders/${staleManualOrder.id}`, { token: currentSupplier.token, status: 404 });

  const directOrder = await makeOrder(1);
  const directAssignment = await http(`/orders/${directOrder.id}/assign-collector`, {
    method: 'POST', body: { collectorId: collector.id },
  });
  const directTask = await CollectorTask.findByPk(directAssignment.task.id);
  assert.equal(directTask.status, 'pending');
  const directItem = await OrderItem.findOne({ where: { orderId: directOrder.id } });
  const directReceiptUrl = `/warehouse/receive/${directOrder.id}`;
  const directItems = [{ orderItemId: directItem.id, productId: directItem.productId, expectedQuantity: 10, receivedQuantity: 8 }];
  await http(`/orders/${directOrder.id}/payment`, { method: 'PATCH', body: { amount: 5 } });
  const receiptPayment = { amount: '7.40', method: 'Перевод', expectedPaidAmount: '5.00' };
  for (const [payment, status] of [
    [{ ...receiptPayment, amount: '12.00' }, 400],
    [{ ...receiptPayment, expectedPaidAmount: '0.00' }, 409],
    [{ ...receiptPayment, amount: '7.401' }, 400],
  ]) {
    await http(directReceiptUrl, { method: 'POST', token: warehouseToken, body: { items: directItems, payment }, status });
  }
  assert.equal(await WarehouseReceipt.count({ where: { orderId: directOrder.id } }), 0);
  assert.equal((await directOrder.reload()).status, 'В сборе');
  assert.equal((await directTask.reload()).status, 'pending');
  const receiptRequests = await Promise.all([1, 2].map(() => fetch(`${base}${directReceiptUrl}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${warehouseToken}` },
    body: JSON.stringify({ items: directItems, payment: receiptPayment }),
  })));
  assert.deepEqual(receiptRequests.map((response) => response.status).sort(), [200, 409]);
  assert.equal(await WarehouseReceipt.count({ where: { orderId: directOrder.id } }), 1);
  assert.equal((await directTask.reload()).status, 'completed');
  assert.equal(directTask.isCollected, false);
  assert.equal(directTask.collectedAt, null);
  assert.equal((await directOrder.reload()).paidAmount, '12.40');
  assert.equal(directOrder.totalAmount, '16.80');
  assert.equal(directOrder.paymentStatus, 'Частично оплачено');
  const directPayments = await Payment.findAll({
    where: { supplierId: directOrder.supplierId }, order: [['id', 'ASC']],
  });
  const relatedPayments = directPayments.filter((payment) => payment.relatedOrderIds.includes(directOrder.id));
  assert.deepEqual(relatedPayments.map(({ amount, paymentMethod, collectorTaskId }) => [amount, paymentMethod, collectorTaskId]), [
    ['5.00', 'Наличные', null], ['7.40', 'Перевод', null],
  ]);
  assert.match((await http(`/orders/${directOrder.id}`)).statusHistory.map((entry) => entry.comment).join('\n'), /Сбор завершён при приёмке на складе/);
  await http(`/orders/${directOrder.id}/assign-collector`, { method: 'POST', body: { collectorId: collector.id }, status: 409 });

  const unpaidOrder = await makeOrder(1);
  const unpaidAssignment = await http(`/orders/${unpaidOrder.id}/assign-collector`, {
    method: 'POST', body: { collectorId: collector.id },
  });
  await http(`/collector/tasks/${unpaidAssignment.task.id}/start`, { method: 'PUT', token: collectorToken });
  const unpaidItem = await OrderItem.findOne({ where: { orderId: unpaidOrder.id } });
  await http(`/warehouse/receive/${unpaidOrder.id}`, { method: 'POST', token: warehouseToken, body: {
    items: [{ orderItemId: unpaidItem.id, productId: unpaidItem.productId, expectedQuantity: 10, receivedQuantity: 10 }], payment: null,
  } });
  assert.equal((await unpaidOrder.reload()).paidAmount, '0.00');
  assert.equal(unpaidOrder.paymentStatus, 'Не оплачено');
  assert.equal((await CollectorTask.findByPk(unpaidAssignment.task.id)).status, 'completed');

  // A receipt from the previous release left the assignment active.
  await directTask.update({ status: 'pending' });
  const visibleCollection = await http('/collector/tasks?bucket=active', { token: collectorToken });
  assert.equal(visibleCollection.tasks.some((task) => task.id === directTask.id), false);
  assert.equal(visibleCollection.stats.pending, visibleCollection.tasks.filter((task) => task.status === 'pending').length);
  assert.equal((await http('/collector/tasks?status=pending', { token: collectorToken })).tasks.some((task) => task.id === directTask.id), false);
  assert.equal((await http('/collector/tasks', { token: collectorToken })).tasks.some((task) => task.id === directTask.id), false);
  console.log('Supplier portal integration passed, including collection, supplier search, cash movements and payment deduplication');
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (notificationServer) await new Promise((resolve) => notificationServer.close(resolve));
  await sequelize.close();
});
