const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const checkRole = require('../middleware/checkRole');
const search = require('../controllers/supplierSearchController');

const router = express.Router();
const managersOnly = checkRole(search.MANAGERS);
const integerId = { min: 1, max: 2147483647 };
const taskId = param('id').isInt(integerId);
const boundedPrice = body('price').isDecimal({ decimal_digits: '0,2' }).isFloat({ min: 0, max: 99999999.99 });
const phoneLength = { min: 10, max: 32 };

const handle = (handler) => async (req, res) => {
  if (!validationResult(req).isEmpty()) {
    return res.status(400).json({ success: false, message: 'Проверьте заполнение полей' });
  }
  try {
    await handler(req, res);
  } catch (error) {
    if (!error.statusCode) console.error('Ошибка поиска поставщиков:', error);
    res.status(error.statusCode || 500).json({
      success: false, message: error.statusCode ? error.message : 'Не удалось выполнить действие в поиске поставщиков',
    });
  }
};

router.use(checkRole([...search.MANAGERS, 'collector', 'warehouse_operator']));
router.get('/', [
  query('priority').optional().isIn(['urgent', 'regular']),
  query('closed').optional().isIn(['true', 'false']),
  query('page').optional().isInt({ min: 1, max: 100000 }),
], handle(search.listTasks));
router.get('/supplier-matches', query('phone').isString().trim().isLength(phoneLength), handle(search.matchSuppliers));
router.post('/', [
  body('productId').isInt(integerId),
  body('procurementListItemId').optional().isInt(integerId),
  body('supplierRequestId').optional().isInt(integerId),
  body('orderItemId').optional().isInt(integerId),
], handle(search.createTask));
router.get('/:id', taskId, handle(search.getTask));
router.post('/:id/suppliers', [
  taskId,
  body('supplierId').optional().isInt(integerId),
  body('phone').if((_, { req }) => !req.body.supplierId).isString().trim().isLength(phoneLength),
  body('name').if((_, { req }) => !req.body.supplierId).isString().trim().isLength({ min: 1, max: 100 }),
  body('marketId').if((_, { req }) => !req.body.supplierId).isInt(integerId),
  body('sectorId').optional().isInt(integerId),
  body('row').optional().isString().trim().isLength({ max: 50 }),
  body('container').optional().isString().trim().isLength({ max: 50 }),
  boundedPrice,
], handle(search.saveOffer));
router.post('/:id/purchase', managersOnly, [
  taskId, body('supplierId').isInt(integerId), body('quantity').isInt(integerId), boundedPrice,
], handle(search.purchase));
router.post('/:id/close', managersOnly, taskId, handle(search.closeTask));

module.exports = router;
