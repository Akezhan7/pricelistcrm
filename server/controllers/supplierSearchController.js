const { Op, QueryTypes, col, fn, where } = require('sequelize');
const {
  sequelize, SupplierSearchTask, Product, ProductVariation, ProductAsset, ProductSupplier, Supplier,
  Market, Sector, Order, OrderItem, ProcurementList, ProcurementListItem, SupplierOrderRequest,
} = require('../models');
const {
  getLastSuccessfulPurchaseForProduct, getOrCreateCurrentList, processProcurementOrders,
} = require('./procurementListController');
const { PROCUREMENT_LIST_STATUSES } = require('../services/procurementListService');
const { PRODUCT_ASSET_TYPES } = require('../services/productAssetService');
const { saveSupplierPrice, syncProductCostPrices } = require('../services/supplierPriceService');

const MANAGERS = ['admin', 'purchase_manager'];
const productAttributes = ['id', 'name', 'internalName', 'article', 'image'];
const supplierAttributes = ['id', 'name', 'phone', 'address', 'row', 'container'];
const open = { closedAt: null };
const urgent = { promotedAt: { [Op.ne]: null } };
const regular = { promotedAt: null };
const orderAttributes = ['id', 'orderNumber', 'status', 'isActive'];

function fail(message, statusCode = 409) {
  throw Object.assign(new Error(message), { statusCode });
}

function normalizePhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `7${digits}`;
  if (digits.length === 11 && digits.startsWith('8')) return `7${digits.slice(1)}`;
  if (digits.length < 11 || digits.length > 15) fail('Проверьте номер телефона', 400);
  return digits;
}

function findSupplierMatches(phone, transaction) {
  const nationalNumber = phone.length === 11 && phone.startsWith('7') ? phone.slice(1) : null;
  const variants = nationalNumber ? [phone, `8${nationalNumber}`, nationalNumber] : [phone];
  return Supplier.findAll({
    where: {
      isActive: true,
      [Op.and]: [where(fn('regexp_replace', col('phone'), '[^0-9]', '', 'g'), { [Op.in]: variants })],
    },
    attributes: supplierAttributes,
    order: [['name', 'ASC']],
    transaction,
  });
}

async function lockKey(key, transaction) {
  await sequelize.query('SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))', {
    replacements: { key }, type: QueryTypes.SELECT, transaction,
  });
}

async function lockedTask(id, transaction, { allowClosed = false } = {}) {
  const task = await SupplierSearchTask.findByPk(id, { transaction, lock: true });
  if (!task) fail('Задача поиска не найдена', 404);
  if (task.closedAt && !allowClosed) fail('Задача поиска уже закрыта');
  return task;
}

async function listTasks(req, res) {
  const { priority = 'urgent', closed, page = '1' } = req.query;
  const pageNumber = Number(page);
  const pageSize = 24;
  const [pendingUrgent, pendingRegular, { rows, count }] = await Promise.all([
    SupplierSearchTask.count({ where: { ...open, ...urgent } }),
    SupplierSearchTask.count({ where: { ...open, ...regular } }),
    SupplierSearchTask.findAndCountAll({
      where: { closedAt: closed === 'true' ? { [Op.ne]: null } : null, ...(priority === 'urgent' ? urgent : regular) },
      include: [{ model: Product, as: 'product', attributes: productAttributes }],
      attributes: ['id', 'createdAt', 'promotedAt', 'closedAt'],
      order: closed === 'true' ? [['closedAt', 'DESC'], ['id', 'DESC']] : [['createdAt', 'ASC'], ['id', 'ASC']],
      limit: pageSize,
      offset: (pageNumber - 1) * pageSize,
    }),
  ]);
  res.json({ success: true, data: {
    tasks: rows, counts: { urgent: pendingUrgent, regular: pendingRegular },
    pagination: { total: count, page: pageNumber, pages: Math.ceil(count / pageSize), limit: pageSize },
  } });
}

async function getTask(req, res) {
  const manager = MANAGERS.includes(req.user.role);
  const task = await SupplierSearchTask.findByPk(req.params.id, { include: [
    { model: Product, as: 'product', attributes: productAttributes },
    { model: ProductVariation, as: 'variation', attributes: ['name', 'value', 'sku'] },
    ...(manager ? [{ model: Order, as: 'purchaseOrder', attributes: orderAttributes }] : []),
  ] });
  if (!task) fail('Задача поиска не найдена', 404);
  const [assets, links, lastPurchase, source] = await Promise.all([
    ProductAsset.findAll({
      where: { productId: task.productId, isActive: true, assetType: [PRODUCT_ASSET_TYPES.PRODUCT_PHOTO, PRODUCT_ASSET_TYPES.SLIDE_JPG] },
      attributes: ['filePath', 'previewPath'],
      order: [['sortOrder', 'ASC'], ['id', 'ASC']],
    }),
    ProductSupplier.findAll({
      where: { productId: task.productId },
      attributes: manager ? ['id', 'supplierPrice'] : ['id'],
      include: [{ model: Supplier, as: 'supplier', attributes: supplierAttributes, required: true, where: { isActive: true } }],
      order: [[{ model: Supplier, as: 'supplier' }, 'name', 'ASC']],
    }),
    manager ? getLastSuccessfulPurchaseForProduct(task.productId) : null,
    manager && task.procurementListItemId
      ? ProcurementListItem.findByPk(task.procurementListItemId, { attributes: ['requestedQuantity'] }) : null,
  ]);
  res.json({ success: true, data: {
    ...task.toJSON(),
    images: [...new Set([task.product?.image, ...assets.map((asset) => asset.previewPath || asset.filePath)].filter(Boolean))],
    suppliers: links.map(({ supplier, supplierPrice }) => ({ ...supplier.toJSON(), ...(manager ? { price: supplierPrice } : {}) })),
    ...(manager ? {
      lastPurchase: lastPurchase && { supplier: lastPurchase.supplier.name, price: lastPurchase.priceAtPurchase },
      requestedQuantity: source?.requestedQuantity ?? task.sourceQuantity ?? null,
    } : {}),
  } });
}

async function createTask(req, res) {
  const productId = Number(req.body.productId);
  const sourceListItemId = Number(req.body.procurementListItemId) || null;
  const sourceRequestId = Number(req.body.supplierRequestId) || null;
  const sourceOrderItemId = Number(req.body.orderItemId) || null;
  if (Boolean(sourceRequestId) !== Boolean(sourceOrderItemId) || (sourceListItemId && sourceRequestId)) {
    fail('Укажите один источник поисковой задачи', 400);
  }
  if (!MANAGERS.includes(req.user.role) && !(sourceListItemId && req.user.role === 'warehouse_operator')) {
    fail('Нет прав на создание задачи поиска', 403);
  }
  const task = await sequelize.transaction(async (transaction) => {
    await lockKey(`supplier-search-product:${productId}`, transaction);
    const product = await Product.findOne({ where: { id: productId, isActive: true }, attributes: ['id'], transaction });
    if (!product) fail('Товар не найден', 404);
    let sourceQuantity = null;
    let sourceProductVariationId = null;
    if (sourceRequestId) {
      const request = await SupplierOrderRequest.findOne({
        where: { id: sourceRequestId, status: ['accepted', 'cancelled', 'manual', 'manual_internal', 'manual_review'] }, transaction,
      });
      const row = request?.requestSnapshot.items.find((item) => item.orderItemId === sourceOrderItemId && item.productId === productId);
      const response = request?.acceptedSnapshot?.manualResponse || request?.responseSnapshot;
      const result = response?.find((item) => item.orderItemId === sourceOrderItemId);
      if (!row || result?.availability !== 'unavailable') fail('Сначала примите ответ, в котором поставщик указал отсутствие товара');
      sourceQuantity = row.quantity;
      sourceProductVariationId = row.productVariationId ?? null;
    }
    let sourceItem = null;
    if (sourceListItemId || sourceRequestId) {
      sourceItem = await ProcurementListItem.findOne({
        where: { ...(sourceListItemId ? { id: sourceListItemId } : {}), productId, orderItemId: null },
        include: [{
          model: ProcurementList, as: 'list', required: true, attributes: ['id'],
          where: { status: PROCUREMENT_LIST_STATUSES.OPEN },
        }],
        transaction,
      });
      if (sourceListItemId && !sourceItem) fail('Позиция уже обработана или отсутствует в открытом закупочном листе');
    }
    const [current] = await SupplierSearchTask.findOrCreate({
      where: { productId, ...open },
      defaults: { createdBy: req.user.id },
      transaction,
    });
    await current.reload({ transaction, lock: true });
    if (current.closedAt) fail('Задача была закрыта. Повторите действие');
    if ((sourceListItemId || sourceRequestId) && !current.promotedAt) {
      await current.update({
        promotedAt: new Date(), promotedBy: req.user.id, procurementListItemId: sourceItem?.id ?? null,
        sourceSupplierRequestId: sourceRequestId, sourceQuantity, sourceProductVariationId,
      }, { transaction });
    }
    return current;
  });
  res.json({ success: true, data: task });
}

async function matchSuppliers(req, res) {
  const suppliers = await findSupplierMatches(normalizePhone(req.query.phone));
  res.json({ success: true, data: suppliers });
}

async function saveOffer(req, res) {
  const input = req.body;
  const supplier = await sequelize.transaction(async (transaction) => {
    const task = await lockedTask(req.params.id, transaction);
    const product = await Product.findOne({ where: { id: task.productId, isActive: true }, transaction, lock: true });
    if (!product) fail('Товар больше не активен');
    let found;
    if (input.supplierId) {
      found = await Supplier.findOne({
        where: { id: input.supplierId, isActive: true }, attributes: supplierAttributes, transaction,
      });
      if (!found) fail('Поставщик не найден', 404);
    } else {
      const phone = normalizePhone(input.phone);
      await lockKey(`supplier-search-phone:${phone}`, transaction);
      const matches = await findSupplierMatches(phone, transaction);
      if (matches.length) fail('Такой телефон уже есть в справочнике. Выберите поставщика из списка');
      const market = await Market.findOne({ where: { id: input.marketId, isActive: true }, transaction });
      const sector = input.sectorId && await Sector.findOne({
        where: { id: input.sectorId, marketId: input.marketId, isActive: true }, transaction,
      });
      if (!market || (input.sectorId && !sector)) fail('Выберите действующие рынок и место из справочника', 400);
      const address = [market.name, sector?.name, input.row && `ряд ${input.row}`, input.container && `контейнер ${input.container}`]
        .filter(Boolean).join(', ');
      if (address.length > 200) fail('Сократите обозначения ряда и контейнера', 400);
      found = await Supplier.create({
        name: input.name, phone: `+${phone}`, address, marketId: market.id,
        sectorId: sector?.id ?? null, sector: sector?.name ?? null, row: input.row || null, container: input.container || null,
      }, { transaction });
    }
    await saveSupplierPrice({
      product, supplierId: found.id, price: input.price, actorId: req.user.id,
      source: 'supplier search', metadata: { supplierSearchTaskId: task.id }, transaction,
    });
    await syncProductCostPrices({ productIds: [product.id], actorId: req.user.id, transaction });
    return Object.fromEntries(supplierAttributes.map((field) => [field, found[field]]));
  });
  res.json({ success: true, data: { supplier } });
}

async function purchase(req, res) {
  const { supplierId, quantity, price } = req.body;
  if (Number(quantity) * Number(price) > 9999999999.99) fail('Сумма заявки превышает допустимую', 400);
  const order = await sequelize.transaction(async (transaction) => {
    const task = await lockedTask(req.params.id, transaction, { allowClosed: true });
    if (task.purchaseOrderId) {
      const existing = await Order.findByPk(task.purchaseOrderId, { attributes: orderAttributes, transaction });
      if (existing) return existing;
    }
    if (task.closedAt) fail('Задача поиска уже закрыта');
    const list = await getOrCreateCurrentList(req.user.id, transaction);
    await list.reload({ transaction, lock: true });
    if (list.status !== PROCUREMENT_LIST_STATUSES.OPEN) fail('Закупочный лист обновился. Повторите действие');
    const link = await ProductSupplier.findOne({ where: { productId: task.productId, supplierId }, transaction });
    if (!link) fail('Сначала привяжите поставщика к этому товару', 400);
    const variationByProduct = new Map();
    if (task.sourceProductVariationId) {
      const variation = await ProductVariation.findOne({
        where: { id: task.sourceProductVariationId, productId: task.productId, isActive: true }, transaction,
      });
      if (!variation) fail('Вариация товара больше не активна');
      variationByProduct.set(task.productId, variation.id);
    }
    if (task.procurementListItemId) {
      const source = await ProcurementListItem.findByPk(task.procurementListItemId, { transaction, lock: true });
      if (source?.orderItemId) {
        const orderedItem = await OrderItem.findByPk(source.orderItemId, { transaction });
        const ordered = orderedItem && await Order.findByPk(orderedItem.orderId, { transaction });
        if (ordered?.isActive && ordered.status !== 'Отменена') fail(`Позиция уже оформлена в заявке ${ordered.orderNumber}`);
      }
    }
    const [item] = await ProcurementListItem.findOrCreate({
      where: { procurementListId: list.id, productId: task.productId, orderItemId: null },
      defaults: { requestedQuantity: quantity, addedByUserId: req.user.id },
      transaction,
    });
    await item.update({
      requestedQuantity: quantity, selectedSupplierId: supplierId, purchasePrice: price, rememberSupplierPrice: true,
    }, { transaction });
    const { orders } = await processProcurementOrders({
      list, items: [item], orderTargets: new Map(), actor: req.user, transaction, variationByProduct,
    });
    const created = orders[0];
    await task.update({ purchaseOrderId: created.id, procurementListItemId: item.id }, { transaction });
    return { id: created.id, orderNumber: created.orderNumber, status: 'Создана', isActive: true };
  });
  res.json({ success: true, data: { order } });
}

async function closeTask(req, res) {
  const task = await sequelize.transaction(async (transaction) => {
    const current = await lockedTask(req.params.id, transaction, { allowClosed: true });
    if (!current.closedAt) await current.update({ closedAt: new Date(), closedBy: req.user.id }, { transaction });
    return current;
  });
  res.json({ success: true, data: task });
}

module.exports = { MANAGERS, listTasks, getTask, createTask, matchSuppliers, saveOffer, purchase, closeTask };
