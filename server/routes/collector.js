const express = require('express');
const { body, param, query, validationResult } = require('express-validator');
const { auth } = require('../middleware/auth');
const checkRole = require('../middleware/checkRole');
const collectorController = require('../controllers/collectorController');
const collectorCash = require('../controllers/collectorCashController');

const router = express.Router();

router.use(auth);
router.use('/supplier-search', require('./supplierSearch'));
router.use(checkRole(['collector', 'admin', 'purchase_manager']));

const validate = (req, res, next) => {
  if (!validationResult(req).isEmpty()) {
    return res.status(400).json({ success: false, message: 'Проверьте данные запроса' });
  }
  next();
};
const taskId = param('id').isInt({ min: 1 });
const managersOnly = checkRole(['admin', 'purchase_manager']);
const isWorkday = (field) => field.matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true });

const handleCash = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (!error.statusCode) console.error('Ошибка учёта оплаты сборщика:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Не удалось выполнить операцию с наличными',
    });
  }
};

router.get('/cash', managersOnly, [
  isWorkday(query('day').optional()),
  query('collectorId').optional().isInt({ min: 1, max: 2147483647 }),
], validate, handleCash(collectorCash.getSummary));

router.post('/cash', managersOnly, [
  isWorkday(body('day')),
  body('collectorId').isInt({ min: 1, max: 2147483647 }),
  body('type').isIn(['issue', 'return']),
  body('amount').isDecimal({ decimal_digits: '0,2' }).isFloat({ min: 0.01, max: 9999999999.99 }),
  body('requestId').isUUID(4),
], validate, handleCash(collectorCash.recordMovement));

// GET /api/collector/tasks - Получить список заданий
router.get(
  '/tasks',
  isWorkday(query('day').optional()),
  query('bucket').optional().isIn(['active', 'completed']),
  query('status').optional().isIn(['pending', 'in_progress', 'completed']),
  query('all').optional().isIn(['true']),
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  validate,
  collectorController.getMyTasks
);

// GET /api/collector/tasks/:id - Получить детальную информацию о задании
router.get('/tasks/:id', taskId, validate, collectorController.getTaskById);

router.use(checkRole(['collector', 'admin']));

// PUT /api/collector/tasks/:id/start - Начать выполнение задания
router.put('/tasks/:id/start', taskId, validate, collectorController.startTask);

router.post('/tasks/:id/payment', [
  taskId,
  body('expectedAmount').isDecimal({ decimal_digits: '0,2' }).isFloat({ min: 0.01, max: 9999999999.99 }),
], validate, handleCash(collectorCash.payCollectedOrder));

// PUT /api/collector/tasks/:id/complete - Завершить задание
router.put(
  '/tasks/:id/complete',
  taskId,
  body('notes').optional().isString().trim(),
  validate,
  collectorController.completeTask
);

router.post(
  '/tasks/:id/discrepancies',
  taskId,
  body('comment').isString().trim().isLength({ min: 1, max: 500 }),
  validate,
  collectorController.reportDiscrepancy
);

// PATCH /api/collector/tasks/:id/notes - Добавить заметку
router.patch(
  '/tasks/:id/notes',
  taskId,
  body('notes').isString().trim().notEmpty(),
  validate,
  collectorController.addNotes
);

// GET /api/collector/stats - Получить статистику
router.get('/stats', collectorController.getCollectorStats);

module.exports = router;
