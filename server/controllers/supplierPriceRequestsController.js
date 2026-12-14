const { isDeepStrictEqual } = require('node:util');
const { Op } = require('sequelize');
const { sequelize, Product, Supplier, SupplierPortalAccount, SupplierPriceRequest } = require('../models');
const { handle } = require('./supplierPortalController');
const { portalError, getSupplierAccessUrl } = require('../services/supplierPortalService');
const { saveSupplierPrice, syncProductCostPrices } = require('../services/supplierPriceService');
const { buildPriceRequestItems, normalizePriceRequestResponse, planPriceRequestApproval } = require('../services/supplierPriceRequestRules');
const { readSupplierResponseWithPhotos, discardUnattachedSupplierPhotos } = require('../middleware/supplierResponsePhotos');

const MAX_ITEMS = 100;
const PAGE_SIZE = 20;
const status = (entry) => entry.approvedAt ? 'reviewed' : entry.respondedAt ? 'awaiting_review' : 'awaiting_supplier';

function summary(entry) {
  return { id: entry.id, status: status(entry), createdAt: entry.createdAt, itemCount: entry.items.length };
}

function serialize(entry) {
  return { ...summary(entry), items: entry.items, response: entry.response,
    approvedItems: entry.approvedItems, respondedAt: entry.respondedAt, approvedAt: entry.approvedAt };
}

async function list(supplierId, rawPage) {
  const page = Number(rawPage ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw portalError(400, 'Некорректная страница');
  const { count, rows } = await SupplierPriceRequest.findAndCountAll({
    where: { supplierId }, order: [['id', 'DESC']], limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
  });
  return { requests: rows.map(summary), pagination: { page, pages: Math.ceil(count / PAGE_SIZE), total: count } };
}

async function find(supplierId, id, transaction) {
  const entry = await SupplierPriceRequest.findOne({
    where: { id, supplierId }, transaction, ...(transaction && { lock: true }),
  });
  if (!entry) throw portalError(404, 'Запрос цен не найден');
  return entry;
}

async function accessUrl(supplierId, id, transaction) {
  const account = await SupplierPortalAccount.findOne({ where: { supplierId, isActive: true }, transaction });
  if (!account) return null;
  const url = new URL(getSupplierAccessUrl(account));
  const params = new URLSearchParams(url.hash.slice(1));
  params.set('priceRequest', String(id));
  url.hash = params.toString();
  return url.toString();
}

const listForStaff = handle((req) => list(req.params.id, req.query.page));
const listForSupplier = handle((req) => list(req.supplierSession.supplierId, req.query.page));
const detailForStaff = handle(async (req) => {
  const entry = await find(req.params.id, req.params.requestId);
  return { ...serialize(entry), accessUrl: await accessUrl(req.params.id, entry.id) };
});
const detailForSupplier = handle(async (req) => serialize(await find(req.supplierSession.supplierId, req.params.requestId)));

const create = handle(async (req) => {
  const { productIds } = req.body || {};
  if (!Array.isArray(productIds) || productIds.length < 1 || productIds.length > MAX_ITEMS
    || new Set(productIds).size !== productIds.length
    || productIds.some((id) => !Number.isInteger(id) || id < 1 || id > 2147483647)) {
    throw portalError(400, 'Выберите от 1 до 100 разных товаров');
  }
  const supplierId = Number(req.params.id);
  return sequelize.transaction(async (transaction) => {
    const supplier = await Supplier.findOne({ where: { id: supplierId, isActive: true }, transaction });
    if (!supplier) throw portalError(404, 'Поставщик не найден или отключён');
    const products = await Product.findAll({
      where: { id: { [Op.in]: productIds }, isActive: true },
      attributes: ['id', 'name', 'article', 'image'], transaction,
    });
    if (products.length !== productIds.length) throw portalError(409, 'Некоторые товары отключены. Проверьте подборку');
    const byId = new Map(products.map((product) => [product.id, product]));
    const entry = await SupplierPriceRequest.create({
      supplierId, items: buildPriceRequestItems(productIds.map((id) => byId.get(id))), createdBy: req.user.id,
    }, { transaction });
    const url = await accessUrl(supplierId, entry.id, transaction);
    if (!url) throw portalError(409, 'Для поставщика нужен активный кабинет');
    return { ...serialize(entry), accessUrl: url };
  });
});

const respond = handle(async (req) => {
  let saved;
  try {
    const { payload, photos } = await readSupplierResponseWithPhotos(req);
    saved = await sequelize.transaction(async (transaction) => {
      const { supplierId, supplierAccountId } = req.supplierSession;
      const entry = await find(supplierId, req.params.requestId, transaction);
      const response = normalizePriceRequestResponse(entry.items, payload?.items, photos);
      if (entry.response) {
        const compare = (rows) => rows.map(({ replacementPhoto, ...row }) => ({
          ...row, photoHash: replacementPhoto?.sha256,
        }));
        if (isDeepStrictEqual(compare(entry.response), compare(response))) return entry;
        throw portalError(409, 'Ответ уже отправлен. Обновите запрос');
      }
      return entry.update({ response, respondedBy: supplierAccountId, respondedAt: new Date() }, { transaction });
    });
    return serialize(saved);
  } finally {
    discardUnattachedSupplierPhotos(req.files, saved?.response);
  }
});

const approve = handle(async (req) => {
  const { selections } = req.body || {};
  if (!Array.isArray(selections)) throw portalError(400, 'Выберите предложения для утверждения');
  const supplierId = Number(req.params.id);
  return sequelize.transaction(async (transaction) => {
    const entry = await find(supplierId, req.params.requestId, transaction);
    if (!entry.response) throw portalError(409, 'Поставщик ещё не ответил');
    if (entry.approvedAt) throw portalError(409, 'Запрос уже рассмотрен');
    const approvedItems = selections.length ? planPriceRequestApproval(entry.response, selections) : [];
    const productIds = approvedItems.map(({ productId }) => productId);
    const products = productIds.length ? await Product.findAll({
      where: { id: { [Op.in]: productIds }, isActive: true }, order: [['id', 'ASC']], lock: true, transaction,
    }) : [];
    if (products.length !== productIds.length) throw portalError(409, 'Одна из выбранных карточек товара отключена');
    const supplier = await Supplier.findOne({ where: { id: supplierId, isActive: true }, transaction });
    if (!supplier) throw portalError(409, 'Поставщик отключён');
    const byId = new Map(products.map((product) => [product.id, product]));
    const now = new Date();
    for (const { productId, requestedProductId, price } of approvedItems) {
      await saveSupplierPrice({
        product: byId.get(productId), supplierId, price, actorId: req.user.id, source: 'supplier price request',
        metadata: { priceRequestId: entry.id, requestedProductId }, transaction, now,
      });
    }
    if (productIds.length) await syncProductCostPrices({ productIds, actorId: req.user.id, transaction, now });
    await entry.update({ approvedItems, approvedBy: req.user.id, approvedAt: now }, { transaction });
    return serialize(entry);
  });
});

module.exports = { listForStaff, listForSupplier, detailForStaff, detailForSupplier, create, respond, approve };
