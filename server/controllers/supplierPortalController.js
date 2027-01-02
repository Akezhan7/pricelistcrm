const { Op } = require('sequelize');
const { sequelize, Supplier, SupplierPortalAccount, SupplierOrderRequest, Product } = require('../models');
const { authenticateSupplier, authenticateSupplierLink, savePortalAccount, publicAccount, getSupplierAccessUrl, portalError } = require('../services/supplierPortalService');
const { submitSupplierResponse, previousSupplierReply } = require('../services/supplierOrderApprovalService');
const { readSupplierResponseWithPhotos, discardUnattachedSupplierPhotos } = require('../middleware/supplierResponsePhotos');

function handle(action) {
  return async (req, res) => {
    try {
      for (const value of Object.values(req.params)) {
        if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 2147483647) {
          discardUnattachedSupplierPhotos(req.files);
          throw portalError(400, 'Некорректный идентификатор');
        }
      }
      res.json({ success: true, data: await action(req) });
    }
    catch (error) {
      const status = error.statusCode || 500;
      if (status === 500) console.error('Supplier portal:', error);
      res.status(status).json({ success: false, message: status === 500 ? 'Не удалось выполнить операцию. Обновите страницу и повторите' : error.message });
    }
  };
}

async function publicRequests(requests) {
  // Photos are current display data; do not modify stored approval snapshots.
  const productIds = [...new Set(requests.flatMap((request) => [
    ...request.requestSnapshot.items, ...(request.acceptedSnapshot?.items || []),
  ].map((item) => item.productId)))];
  const products = productIds.length
    ? await Product.findAll({ where: { id: { [Op.in]: productIds } }, attributes: ['id', 'image'], raw: true })
    : [];
  const images = new Map(products.map((product) => [Number(product.id), product.image]));
  const history = new Map(requests.map((request) => [request.id, request]));
  return requests.map((request) => ({
    ...publicRequest(request, images),
    ...(request.status === 'awaiting_supplier' && request.requestSnapshot.reopenedFromRequestId && {
      draftResponse: previousSupplierReply(request, history.get(request.requestSnapshot.reopenedFromRequestId)),
    }),
  }));
}

function publicRequest(request, images) {
  const accepted = request.acceptedSnapshot;
  return { id: request.id, orderId: request.orderId, revision: request.revision, status: request.status,
    requestSnapshot: { ...request.requestSnapshot,
      items: request.requestSnapshot.items.map((item) => ({ ...item, image: images.get(Number(item.productId)) ?? null })) },
    responseSnapshot: request.responseSnapshot,
    acceptedSnapshot: accepted ? { totalAmount: accepted.totalAmount, status: accepted.status,
      items: accepted.items.map(({ id, productId, productVariationId, quantity, priceAtPurchase, name, article, variationName, variationValue, variationSku }) =>
        ({ id, productId, productVariationId, quantity, priceAtPurchase, name, article, variationName, variationValue, variationSku,
          image: images.get(Number(productId)) ?? null })) } : null,
    createdAt: request.createdAt, respondedAt: request.respondedAt, decidedAt: request.decidedAt,
    decisionReason: accepted?.manualInput ? null : request.decisionReason };
}

const login = handle((req) => authenticateSupplier(req.body || {}));
const loginWithLink = handle((req) => {
  if (typeof req.body?.key !== 'string' || req.body.key.length > 4096) throw portalError(401, 'Ссылка для входа недействительна');
  return authenticateSupplierLink(req.body.key);
});
const me = handle((req) => req.supplierSession.account);
const getAccount = handle(async (req) => {
  if (!(await Supplier.findByPk(req.params.id))) throw portalError(404, 'Поставщик не найден');
  const account = await SupplierPortalAccount.findOne({ where: { supplierId: req.params.id } });
  return account ? { ...publicAccount(account), accessUrl: getSupplierAccessUrl(account) } : null;
});
const saveAccount = handle(async (req) => {
  const account = await savePortalAccount({ supplierId: req.params.id, actorId: req.user.id, payload: req.body || {} });
  return { ...account, accessUrl: getSupplierAccessUrl(account) };
});
const listOrders = handle(async (req) => {
  const page = Number(req.query.page || 1);
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw portalError(400, 'Некорректная страница');
  const supplierId = req.supplierSession.supplierId;
  const where = { supplierId, id: { [Op.in]: sequelize.literal(`(SELECT DISTINCT ON (order_id) id FROM supplier_order_requests WHERE supplier_id = ${sequelize.escape(supplierId)} AND request_snapshot->>'internalOnly' IS DISTINCT FROM 'true' ORDER BY order_id, revision DESC)`) } };
  if (req.query.status) {
    if (!['awaiting_supplier', 'awaiting_buyer', 'accepted', 'rejected', 'withdrawn', 'superseded', 'cancelled', 'manual', 'manual_review'].includes(req.query.status)) throw portalError(400, 'Некорректный фильтр');
    where.status = req.query.status;
  }
  const { count, rows } = await SupplierOrderRequest.findAndCountAll({ where, limit: 20, offset: (page - 1) * 20, order: [['createdAt', 'DESC']] });
  return { orders: rows.map((request) => ({ id: request.orderId, requestId: request.id,
    orderNumber: request.requestSnapshot.orderNumber, revision: request.revision, status: request.status,
    createdAt: request.createdAt, itemCount: request.requestSnapshot.items.length })),
    pagination: { page, total: count, pages: Math.ceil(count / 20) } };
});
const orderDetails = handle(async (req) => {
  const requests = await SupplierOrderRequest.findAll({
    where: { orderId: req.params.orderId, supplierId: req.supplierSession.supplierId,
      [Op.and]: sequelize.literal("request_snapshot->>'internalOnly' IS DISTINCT FROM 'true'") },
    order: [['revision', 'DESC']],
  });
  if (!requests.length) throw portalError(404, 'Заявка не найдена');
  return { requests: await publicRequests(requests) };
});
const submitResponse = handle(async (req) => {
  let request;
  try {
    const { payload, photos } = await readSupplierResponseWithPhotos(req);
    if (!Number.isInteger(payload?.requestId) || payload.requestId < 1) throw portalError(400, 'Некорректный номер запроса');
    request = await submitSupplierResponse({
      orderId: Number(req.params.orderId), requestId: payload.requestId, items: payload.items, photos,
      supplierAccountId: req.supplierSession.supplierAccountId, supplierId: req.supplierSession.supplierId,
    });
    return (await publicRequests([request]))[0];
  } finally {
    discardUnattachedSupplierPhotos(req.files, request?.responseSnapshot);
  }
});

module.exports = { handle, login, loginWithLink, me, getAccount, saveAccount, listOrders, orderDetails, submitResponse };
