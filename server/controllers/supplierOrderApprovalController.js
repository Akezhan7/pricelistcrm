const { handle } = require('./supplierPortalController');
const { Order, User, SupplierPortalAccount, SupplierOrderRequest, ProductLifecyclePurchase, ProcurementListItem } = require('../models');
const { portalError, getSupplierAccessUrl } = require('../services/supplierPortalService');
const { publishSupplierRequest, decideSupplierResponse } = require('../services/supplierOrderApprovalService');

exports.publish = handle((req) => publishSupplierRequest({ orderId: Number(req.params.id), actorId: req.user.id, publicComment: req.body?.publicComment }));
exports.decide = handle((req) => decideSupplierResponse({ ...req.body, orderId: Number(req.params.id),
  requestId: Number(req.params.requestId), actorId: req.user.id }));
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
