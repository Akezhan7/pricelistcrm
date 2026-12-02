const { handle } = require('./supplierPortalController');
const { QueryTypes } = require('sequelize');
const { sequelize, Order, Supplier, User, SupplierPortalAccount, SupplierOrderRequest, ProductLifecyclePurchase, ProcurementListItem } = require('../models');
const { portalError, getSupplierAccessUrl } = require('../services/supplierPortalService');
const { publishSupplierRequest, decideSupplierResponse, getManualSupplierDraft, confirmSupplierManually } = require('../services/supplierOrderApprovalService');
const { summarizeSupplierResponse, PENDING_SUPPLIER_RESPONSE_STATUSES } = require('../services/supplierResponseNotifications');

exports.publish = handle((req) => publishSupplierRequest({ orderId: Number(req.params.id), actorId: req.user.id, publicComment: req.body?.publicComment }));
exports.decide = handle((req) => decideSupplierResponse({ ...req.body, orderId: Number(req.params.id),
  requestId: Number(req.params.requestId), actorId: req.user.id }));
exports.manualDraft = handle((req) => getManualSupplierDraft({ orderId: Number(req.params.id) }));
exports.confirmManually = handle((req) => confirmSupplierManually({ ...req.body, orderId: Number(req.params.id), actorId: req.user.id }));

exports.pendingResponses = handle(async (_req) => {
  const requests = await SupplierOrderRequest.findAll({
    where: { status: PENDING_SUPPLIER_RESPONSE_STATUSES },
    attributes: ['id', 'orderId', 'supplierId', 'status', 'respondedAt', 'requestSnapshot', 'responseSnapshot', 'acceptedSnapshot'],
    order: [['respondedAt', 'DESC'], ['id', 'DESC']],
    raw: true,
  });
  if (!requests.length) return [];

  const suppliers = await Supplier.findAll({
    where: { id: [...new Set(requests.map(({ supplierId }) => supplierId))] },
    attributes: ['id', 'name'],
    raw: true,
  });
  const names = new Map(suppliers.map(({ id, name }) => [id, name]));
  return requests.map((request) => ({
    requestId: request.id,
    orderId: request.orderId,
    orderNumber: request.requestSnapshot.orderNumber,
    supplierName: names.get(request.supplierId),
    status: request.status,
    respondedAt: request.respondedAt,
    ...summarizeSupplierResponse(request, request.responseSnapshot),
  }));
});

function isCalendarDay(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

exports.processingStats = handle(async (req) => {
  const { dateFrom, dateTo } = req.query;
  if (!isCalendarDay(dateFrom) || !isCalendarDay(dateTo) || dateFrom > dateTo) {
    throw portalError(400, 'Укажите корректный период');
  }
  const supplierId = Number(req.params.id);
  if (!await Supplier.findByPk(supplierId, { attributes: ['id'] })) throw portalError(404, 'Поставщик не найден');
  const [counts] = await sequelize.query(`
    SELECT (count(*) FILTER (WHERE action = 'manual'))::integer AS manual,
           (count(*) FILTER (WHERE action IN ('accept', 'cancel_unavailable')))::integer AS portal
    FROM (
      SELECT DISTINCT ON (r.order_id) event.value->>'action' AS action
      FROM supplier_order_requests r
      CROSS JOIN LATERAL jsonb_array_elements(r.decision_history) WITH ORDINALITY AS event(value, position)
      WHERE r.supplier_id = :supplierId AND event.value->>'action' IN ('manual', 'accept', 'cancel_unavailable')
        AND (event.value->>'at')::timestamptz >= (CAST(:dateFrom AS date)::timestamp AT TIME ZONE 'Asia/Qyzylorda')
        AND (event.value->>'at')::timestamptz < ((CAST(:dateTo AS date) + 1)::timestamp AT TIME ZONE 'Asia/Qyzylorda')
      ORDER BY r.order_id, (event.value->>'at')::timestamptz DESC, r.revision DESC, event.position DESC
    ) decisions`, { replacements: { supplierId, dateFrom, dateTo }, type: QueryTypes.SELECT });
  return counts;
});

exports.history = handle(async (req) => {
  const order = await Order.findByPk(req.params.id);
  if (!order) throw portalError(404, 'Заявка не найдена');
  const requests = await SupplierOrderRequest.findAll({ where: { orderId: req.params.id }, order: [['revision', 'DESC']], include: [
    { model: User, as: 'publisher', attributes: ['id', 'name'] },
    { model: SupplierPortalAccount, as: 'respondent', attributes: ['id', 'login'] },
  ] });
  const lifecycle = await ProductLifecyclePurchase.findAll({ where: { orderId: req.params.id }, attributes: ['orderItemId'] });
  const sourceIds = requests[0]?.requestSnapshot?.items.map((item) => item.orderItemId) || [];
  const linked = sourceIds.length ? await ProcurementListItem.findAll({ where: { orderItemId: sourceIds }, attributes: ['orderItemId'] }) : [];
  const canShareAccess = ['admin', 'purchase_manager'].includes(req.user.role);
  const account = canShareAccess && !requests[0]?.requestSnapshot?.internalOnly && requests[0]?.supplierId === order.supplierId
    ? await SupplierPortalAccount.findOne({ where: { supplierId: order.supplierId, isActive: true } }) : null;
  return { requests, accessUrl: account ? getSupplierAccessUrl(account, Number(req.params.id)) : null,
    lifecycleItemIds: lifecycle.map((item) => item.orderItemId), linkedProcurementItemIds: linked.map((item) => item.orderItemId) };
});
