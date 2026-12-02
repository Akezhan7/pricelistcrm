const { createHash } = require('crypto');
const { isDeepStrictEqual } = require('util');
const { portalError, ensurePortalAccount } = require('./supplierPortalService');

const ACTIVE_STATUSES = ['awaiting_supplier', 'awaiting_buyer'];
const CONFIRMED_STATUSES = ['accepted', 'manual', 'manual_internal', 'manual_review'];
const PUBLISH_STATUSES = ['Создана', 'Отправлена поставщику', 'Частично подтверждена', 'Подтверждена'];

function money(value) {
  if (!['number', 'string'].includes(typeof value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value)) || !Number.isFinite(Number(value)) || Number(value) > 99999999.99) {
    throw portalError(400, 'Укажите корректную цену с точностью до двух знаков');
  }
  return Number(value).toFixed(2);
}

function buildRequestSnapshot(order, items, publicComment = '') {
  return { orderId: Number(order.id), orderNumber: order.orderNumber, supplierId: Number(order.supplierId),
    type: order.type, publicComment,
    items: [...items].sort((a, b) => a.id - b.id).map((item) => ({ orderItemId: Number(item.id),
      productId: Number(item.productId), productVariationId: item.productVariationId ? Number(item.productVariationId) : null,
      name: item.product?.name || '', article: item.product?.article || '',
      variationName: item.variation?.name || item.productVariation?.name || '',
      variationValue: item.variation?.value || item.productVariation?.value || '',
      variationSku: item.variation?.sku || item.productVariation?.sku || '',
      quantity: Number(item.quantity), unitPrice: money(item.priceAtPurchase) })) };
}

function hashSnapshot(snapshot) {
  const data = { supplierId: snapshot.supplierId, type: snapshot.type, publicComment: snapshot.publicComment,
    items: snapshot.items.map(({ orderItemId, productId, productVariationId, quantity, unitPrice }) =>
      ({ orderItemId, productId, productVariationId, quantity, unitPrice })) };
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function normalizeSupplierResponse(snapshot, items) {
  if (!Array.isArray(items) || items.length !== snapshot.items.length) throw portalError(400, 'Ответьте на каждую позицию заявки');
  const byId = new Map();
  for (const item of items) {
    if (!item || !Number.isInteger(item.orderItemId) || byId.has(item.orderItemId)) throw portalError(400, 'Некорректные или повторные позиции');
    byId.set(item.orderItemId, item);
  }
  return snapshot.items.map((original) => {
    const item = byId.get(original.orderItemId);
    if (!item || !['available', 'unavailable', 'replacement'].includes(item.availability)) throw portalError(400, 'Некорректная позиция или наличие');
    const unavailable = item.availability === 'unavailable';
    if (!Number.isInteger(item.quantity) || item.quantity < (unavailable ? 0 : 1) || item.quantity > original.quantity || (unavailable && item.quantity !== 0)) {
      throw portalError(400, 'Количество должно быть целым, не больше запрошенного; для отсутствующего товара — 0');
    }
    const comment = typeof item.comment === 'string' ? item.comment.trim() : '';
    const replacementDescription = typeof item.replacementDescription === 'string' ? item.replacementDescription.trim() : '';
    if (comment.length > 2000 || replacementDescription.length > 1000) throw portalError(400, 'Слишком длинный комментарий или описание');
    if (item.availability === 'replacement' && !replacementDescription) throw portalError(400, 'Опишите предлагаемый товар на замену');
    return { orderItemId: original.orderItemId, availability: item.availability, quantity: item.quantity,
      unitPrice: unavailable ? '0.00' : money(item.unitPrice), comment,
      replacementDescription: item.availability === 'replacement' ? replacementDescription : '' };
  });
}

function buildAcceptedItems({ snapshot, response, replacements = {}, lifecycleItemIds = [] }) {
  let totalCents = 0;
  let partial = false;
  const items = [];
  for (const proposed of response) {
    const original = snapshot.items.find((item) => item.orderItemId === proposed.orderItemId);
    if (!original) throw portalError(400, 'Строка ответа не найдена в запросе');
    if (proposed.availability === 'unavailable') { partial = true; continue; }
    const replacement = proposed.availability === 'replacement' ? replacements[original.orderItemId] : null;
    if (proposed.availability === 'replacement') {
      if (lifecycleItemIds.includes(original.orderItemId)) throw portalError(409, 'Замену первичного lifecycle-закупа оформите штатным изменением заявки после отзыва согласования');
      if (!replacement || !Number.isInteger(replacement.productId) || replacement.productId <= 0 ||
          (replacement.productVariationId != null && (!Number.isInteger(replacement.productVariationId) || replacement.productVariationId <= 0))) {
        throw portalError(400, 'Выберите карточку товара и вариацию для каждой замены');
      }
      partial = true;
    }
    if (proposed.quantity !== original.quantity) partial = true;
    const cents = Math.round(Number(money(proposed.unitPrice)) * 100) * proposed.quantity;
    totalCents += cents;
    if (!Number.isSafeInteger(totalCents) || totalCents > 999999999999) throw portalError(400, 'Превышена допустимая сумма заявки');
    items.push({ id: original.orderItemId, productId: replacement?.productId ?? original.productId,
      productVariationId: replacement ? (replacement.productVariationId ?? null) : original.productVariationId,
      quantity: proposed.quantity, priceAtPurchase: money(proposed.unitPrice) });
  }
  if (!items.length) throw portalError(409, 'Все позиции отсутствуют. Верните ответ или отмените заявку');
  return { items, totalAmount: (totalCents / 100).toFixed(2), status: partial ? 'Частично подтверждена' : 'Подтверждена' };
}

function assertSupplierApprovalAllowsAction({ order, request, action, hasReceipt = false }) {
  if (!request || ['withdrawn', 'superseded'].includes(request.status)) return;
  const confirmed = CONFIRMED_STATUSES.includes(request.status);
  if (confirmed && hasReceipt) return;
  if (ACTIVE_STATUSES.includes(request.status) || request.status === 'rejected' || (confirmed && action === 'edit')) {
    throw Object.assign(portalError(409, 'Сначала примите ответ поставщика или отзовите согласование с указанием причины'), { code: 'SUPPLIER_APPROVAL_REQUIRED' });
  }
}

async function latestRequest(orderId, transaction) {
  const { SupplierOrderRequest } = require('../models');
  return SupplierOrderRequest.findOne({ where: { orderId }, order: [['revision', 'DESC']], transaction,
    ...(transaction ? { lock: true } : {}) });
}

async function assertOrderSupplierApproval({ order, transaction, action = 'advance' }) {
  const request = await latestRequest(order.id, transaction);
  const { WarehouseReceipt } = require('../models');
  const hasReceipt = CONFIRMED_STATUSES.includes(request?.status) && action === 'edit'
    ? (await WarehouseReceipt.count({ where: { orderId: order.id }, transaction })) > 0 : false;
  assertSupplierApprovalAllowsAction({ order, request, action, hasReceipt });
}

async function lockAndCheckOrder(order, transaction, action = 'advance') {
  const { Order } = require('../models');
  const current = await Order.findByPk(order.id, { transaction, lock: true });
  if (!current?.isActive) throw portalError(409, 'Заявка удалена или недоступна');
  order.set(current.get({ plain: true }));
  await assertOrderSupplierApproval({ order: current, transaction, action });
}

async function loadItems(orderId, transaction) {
  const { OrderItem, Product, ProductVariation } = require('../models');
  return OrderItem.findAll({ where: { orderId }, include: [
    { model: Product, as: 'product', attributes: ['name', 'article'] },
    { model: ProductVariation, as: 'variation', attributes: ['name', 'value', 'sku'] },
  ], order: [['id', 'ASC']], transaction });
}

async function assertBeforeCollection(order, transaction) {
  const { Payment, WarehouseReceipt, CollectorTask } = require('../models');
  const { Op } = require('sequelize');
  if (!order.isActive || order.type !== 'purchase' || !order.supplierId || !PUBLISH_STATUSES.includes(order.status) || Number(order.paidAmount) !== 0) {
    throw portalError(409, 'Согласование доступно только до оплаты, сбора и приёмки закупочной заявки');
  }
  const [payments, receipts, tasks] = await Promise.all([
    Payment.count({ where: { relatedOrderIds: { [Op.contains]: [Number(order.id)] } }, transaction }),
    WarehouseReceipt.count({ where: { orderId: order.id }, transaction }),
    CollectorTask.count({ where: { orderId: order.id }, transaction }),
  ]);
  if (payments || receipts || tasks) throw portalError(409, 'По заявке уже есть платёж, сбор или приёмка');
}

async function lockedOrder(orderId, callback, existingTransaction) {
  const { sequelize, Order } = require('../models');
  const run = async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: true });
    if (!order) throw portalError(404, 'Заявка не найдена');
    return callback(order, transaction);
  };
  return existingTransaction ? run(existingTransaction) : sequelize.transaction(run);
}

async function setOrderStatus(order, status, actorId, comment, transaction) {
  const { OrderStatusHistory } = require('../models');
  const oldStatus = order.status;
  await order.update({ status }, { transaction });
  if (oldStatus !== status) await OrderStatusHistory.create({ orderId: order.id, oldStatus, newStatus: status,
    changedBy: actorId, comment, changedAt: new Date() }, { transaction });
}

async function recordDecision(request, action, actorId, reason, transaction) {
  const { User } = require('../models');
  const actor = await User.findByPk(actorId, { attributes: ['id', 'name'], transaction });
  const at = new Date();
  return { decidedBy: actorId, decidedAt: at, decisionReason: reason || null,
    decisionHistory: [...(request.decisionHistory || []), { action, actorId, actorName: actor.name, at: at.toISOString(), reason: reason || null }] };
}

async function publishSupplierRequest({ orderId, actorId, publicComment = '', transaction }) {
  if (typeof publicComment !== 'string' || publicComment.length > 2000) throw portalError(400, 'Комментарий: максимум 2000 символов');
  const { Supplier, SupplierOrderRequest } = require('../models');
  return lockedOrder(orderId, async (order, transaction) => {
    await assertBeforeCollection(order, transaction);
    const supplier = await Supplier.findByPk(order.supplierId, { transaction });
    if (!supplier?.isActive) throw portalError(409, 'Поставщик недоступен для согласования');
    await ensurePortalAccount({ supplierId: order.supplierId, actorId, transaction });
    const items = await loadItems(order.id, transaction);
    if (!items.length) throw portalError(409, 'В заявке нет товаров');
    const snapshot = buildRequestSnapshot(order, items, publicComment.trim());
    const contentHash = hashSnapshot(snapshot);
    const previous = await latestRequest(order.id, transaction);
    if (previous?.status === 'awaiting_supplier' && previous.contentHash === contentHash) return previous;
    if (previous && ['awaiting_buyer', ...CONFIRMED_STATUSES].includes(previous.status)) throw portalError(409, 'Сначала примите, верните или отзовите предыдущий ответ');
    if (previous && ACTIVE_STATUSES.includes(previous.status)) await previous.update({ status: 'superseded',
      ...(await recordDecision(previous, 'superseded', actorId, 'Опубликована новая редакция', transaction)) }, { transaction });
    const request = await SupplierOrderRequest.create({ orderId: order.id, supplierId: order.supplierId,
      revision: (previous?.revision || 0) + 1, status: 'awaiting_supplier', requestSnapshot: snapshot,
      contentHash, publishedBy: actorId }, { transaction });
    await setOrderStatus(order, 'Отправлена поставщику', actorId, `Опубликовано в кабинете поставщика, редакция ${request.revision}`, transaction);
    return request;
  }, transaction);
}

async function submitSupplierResponse({ orderId, requestId, supplierAccountId, supplierId, items }) {
  const { SupplierOrderRequest, SupplierPortalAccount, Supplier } = require('../models');
  const { queueSupplierResponseNotification } = require('./supplierResponseNotifications');
  return lockedOrder(orderId, async (order, transaction) => {
    const account = await SupplierPortalAccount.findByPk(supplierAccountId, { transaction });
    const supplier = account && await Supplier.findByPk(account.supplierId, { transaction });
    if (!account?.isActive || !supplier?.isActive || Number(account.supplierId) !== Number(supplierId)) throw portalError(401, 'Доступ отключён');
    const request = await SupplierOrderRequest.findOne({ where: { id: requestId, orderId, supplierId }, transaction, lock: true });
    if (!request) throw portalError(404, 'Запрос не найден');
    const response = normalizeSupplierResponse(request.requestSnapshot, items);
    if (request.responseSnapshot) {
      if (isDeepStrictEqual(request.responseSnapshot, response)) return request;
      throw portalError(409, 'Ответ уже отправлен. Обновите заявку');
    }
    await assertBeforeCollection(order, transaction);
    const latest = await latestRequest(orderId, transaction);
    if (latest?.id !== request.id || request.status !== 'awaiting_supplier' || Number(order.supplierId) !== Number(supplierId)) throw portalError(409, 'Эта редакция больше не актуальна');
    const current = buildRequestSnapshot(order, await loadItems(order.id, transaction), request.requestSnapshot.publicComment);
    if (hashSnapshot(current) !== request.contentHash) throw portalError(409, 'Заявка изменена. Запросите новую редакцию');
    await request.update({ responseSnapshot: response, respondedBy: supplierAccountId,
      respondedAt: new Date(), status: 'awaiting_buyer' }, { transaction });
    await queueSupplierResponseNotification({ request, supplier, response, transaction });
    return request;
  });
}

async function decideSupplierResponse({ orderId, requestId, actorId, action, reason, replacements = {}, rememberSupplierPrices = [] }) {
  if (!['accept', 'reject', 'withdraw'].includes(action)) throw portalError(400, 'Некорректное решение');
  if (action !== 'accept' && (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)) throw portalError(400, 'Укажите причину, максимум 2000 символов');
  if (!replacements || typeof replacements !== 'object' || Array.isArray(replacements) || !Array.isArray(rememberSupplierPrices)) throw portalError(400, 'Некорректные параметры принятия');
  const { SupplierOrderRequest, OrderItem, Product, ProductVariation, ProductLifecyclePurchase,
    OrderCorrection, OrderConfirmation, ProcurementListItem } = require('../models');
  const { buildOrderItemSyncPlan } = require('./orderItemSyncService');
  const { snapshotOrder } = require('./orderCorrectionService');
  const { releaseOrderItemLinks } = require('./orderItemLinkService');
  const { rememberOrderItemPrices } = require('./supplierPriceService');
  return lockedOrder(orderId, async (order, transaction) => {
    const request = await latestRequest(order.id, transaction);
    if (!request || request.id !== Number(requestId)) throw portalError(409, 'Запрос больше не актуален');
    if ((action === 'accept' && request.status === 'accepted') || (action === 'reject' && request.status === 'rejected') ||
        (action === 'withdraw' && request.status === 'withdrawn')) return request;
    await assertBeforeCollection(order, transaction);
    if (action === 'withdraw') {
      if (!['awaiting_supplier', 'awaiting_buyer', 'accepted', 'rejected'].includes(request.status)) throw portalError(409, 'Согласование уже завершено');
      await request.update({ status: 'withdrawn', ...(await recordDecision(request, 'withdraw', actorId, reason.trim(), transaction)) }, { transaction });
      await setOrderStatus(order, 'Создана', actorId, `Согласование отозвано: ${reason.trim()}`, transaction);
      return request;
    }
    if (request.status !== 'awaiting_buyer') throw portalError(409, 'Сначала дождитесь ответа поставщика');
    if (action === 'reject') {
      await request.update({ status: 'rejected', ...(await recordDecision(request, 'reject', actorId, reason.trim(), transaction)) }, { transaction });
      return request;
    }
    const existing = await loadItems(order.id, transaction);
    const current = buildRequestSnapshot(order, existing, request.requestSnapshot.publicComment);
    if (hashSnapshot(current) !== request.contentHash) throw portalError(409, 'Состав заявки изменён. Нужен новый запрос');
    const lifecycle = await ProductLifecyclePurchase.findAll({ where: { orderId: order.id }, transaction, lock: true });
    const accepted = buildAcceptedItems({ snapshot: request.requestSnapshot, response: request.responseSnapshot,
      replacements, lifecycleItemIds: lifecycle.map((item) => Number(item.orderItemId)) });
    for (const item of accepted.items) {
      const product = await Product.findByPk(item.productId, { transaction });
      if (!product?.isActive) throw portalError(400, 'Выбранный товар не найден или отключён');
      const variation = item.productVariationId ? await ProductVariation.findOne({ where: { id: item.productVariationId, productId: item.productId, isActive: true }, transaction }) : null;
      if (item.productVariationId && !variation) throw portalError(400, 'Вариация не относится к выбранному товару');
      Object.assign(item, { name: product.name, article: product.article, variationName: variation?.name || '', variationValue: variation?.value || '', variationSku: variation?.sku || '' });
      item.notes = existing.find((row) => row.id === item.id)?.notes || null;
    }
    const beforeData = snapshotOrder(order, existing);
    const plan = buildOrderItemSyncPlan({ orderId: order.id, existingItems: existing, lifecyclePurchases: lifecycle,
      incomingItems: accepted.items, allowLifecycleRelease: true });
    for (const update of plan.updates) {
      await OrderItem.update(update.data, { where: { id: update.id, orderId: order.id }, transaction, individualHooks: true });
      const original = existing.find((row) => row.id === update.id);
      if (Number(original.productId) !== update.data.productId) {
        await ProcurementListItem.update({ productId: update.data.productId }, { where: { orderItemId: update.id }, transaction });
      }
    }
    if (plan.deleteIds.length) {
      await releaseOrderItemLinks({ order, orderItemIds: plan.deleteIds, actorId, transaction });
      const { Op } = require('sequelize');
      await OrderItem.destroy({ where: { id: { [Op.in]: plan.deleteIds }, orderId: order.id }, transaction });
    }
    for (const update of plan.lifecyclePurchaseUpdates) await ProductLifecyclePurchase.update(update.data, { where: { id: update.id }, transaction });
    const finalItems = await OrderItem.findAll({ where: { orderId: order.id }, order: [['id', 'ASC']], transaction });
    await order.update({ totalAmount: accepted.totalAmount }, { transaction });
    await setOrderStatus(order, accepted.status, actorId, `Принят ответ поставщика, редакция ${request.revision}`, transaction);
    await OrderConfirmation.destroy({ where: { orderId: order.id }, transaction });
    await OrderConfirmation.bulkCreate(accepted.items.map((item) => ({ orderId: order.id, productId: item.productId,
      requestedQuantity: request.requestSnapshot.items.find((row) => row.orderItemId === item.id).quantity,
      confirmedQuantity: item.quantity, isAvailable: true, supplierComment: 'Согласовано через кабинет поставщика' })), { transaction });
    await OrderCorrection.create({ orderId: order.id, correctionType: 'pre_receipt_edit', reason: `Принят ответ поставщика, редакция ${request.revision}`,
      beforeData, afterData: snapshotOrder(order, finalItems), changedBy: actorId, createdAt: new Date() }, { transaction });
    await rememberOrderItemPrices({ items: accepted.items.map((item) => ({ ...item, rememberSupplierPrice: rememberSupplierPrices.includes(item.id) })),
      supplierId: order.supplierId, actorId, metadata: { orderId: order.id, orderNumber: order.orderNumber }, transaction });
    await request.update({ acceptedSnapshot: accepted,
      status: 'accepted', ...(await recordDecision(request, 'accept', actorId, null, transaction)) }, { transaction });
    return request;
  });
}

module.exports = { ACTIVE_STATUSES, normalizeSupplierResponse, buildRequestSnapshot, hashSnapshot, buildAcceptedItems,
  assertSupplierApprovalAllowsAction, assertOrderSupplierApproval, lockAndCheckOrder, latestRequest,
  publishSupplierRequest, submitSupplierResponse, decideSupplierResponse };
