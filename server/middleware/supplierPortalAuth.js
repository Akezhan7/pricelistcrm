const { getSupplierSession } = require('../services/supplierPortalService');

module.exports = async (req, res, next) => {
  try {
    req.supplierSession = await getSupplierSession(req.header('Authorization')?.replace(/^Bearer /, ''));
    next();
  } catch (error) {
    const status = error.statusCode || 500;
    if (status === 500) console.error('Supplier portal session:', error);
    res.status(status).json({ success: false, message: status === 500 ? 'Не удалось проверить сессию' : error.message });
  }
};
