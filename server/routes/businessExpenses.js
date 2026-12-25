const express = require('express');
const multer = require('multer');
const { auth, requireRole } = require('../middleware/auth');
const { expenseError } = require('../services/businessExpenseRules');
const expenses = require('../services/businessExpensesService');
const { SalaryProfile } = require('../models/BusinessExpenses');
const schedules = require('../services/businessExpenseSchedules');
const packaging = require('../services/businessPackagingService');

const router = express.Router();
const manager = requireRole('admin');
const allowedEmails = new Set(['saduov_web@gmail.com', 'plastkrepsatu13@gmail.com']);
const allowed = (user) => user.role === 'admin' && allowedEmails.has(user.email?.trim().toLowerCase());
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8, fieldSize: 8192 },
  fileFilter(_req, file, done) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.mimetype)) {
      return done(expenseError('Разрешены PDF, JPG, PNG и WebP'));
    }
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return done(null, true);
  },
}).single('file');

function handle(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ success: false, message: 'Запись с такими данными уже существует' });
      }
      if (error.status) return res.status(error.status).json({
        success: false, message: error.message, code: error.code, remaining: error.remaining,
      });
      return next(error);
    }
  };
}

const read = (handler) => handle(async (req, res) => res.json({ success: true, data: await handler(req) }));
const uploadFile = (req, res, next) => upload(req, res, (error) => {
  if (!error) return next();
  return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE'
    ? 'Размер файла должен быть до 5 МБ' : error.message });
});
const checkExpense = handle(async (req, _res, next) => {
  await expenses.findExpense(req.params.id, req.user);
  next();
});

router.use(auth, (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
router.get('/access', read(({ user }) => ({ allowed: allowed(user) })));
router.use((req, res, next) => {
  if (allowed(req.user)) return next();
  return res.status(403).json({ success: false, message: 'У вас нет доступа к расходам бизнеса' });
});
router.param('id', (req, res, next, value) => {
  if (/^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647) return next();
  return res.status(400).json({ success: false, message: 'Некорректный идентификатор записи' });
});
router.param('itemId', (req, res, next, value) => {
  if (/^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647) return next();
  return res.status(400).json({ success: false, message: 'Некорректный идентификатор записи' });
});

router.get('/directory', manager, read(() => expenses.directory()));
router.get('/salary-profiles', manager, read(() => SalaryProfile.findAll({ order: [['name', 'ASC']] })));
router.post('/salary-profiles', manager, read(({ body }) => schedules.saveProfile(null, body)));
router.patch('/salary-profiles/:id', manager, read(({ params, body }) => schedules.saveProfile(params.id, body)));
router.get('/packaging', read(({ query }) => packaging.list(query.month, query.from, query.to)));
router.post('/packaging/materials', manager, read(({ body }) => packaging.saveMaterial(null, body)));
router.patch('/packaging/materials/:id', manager, read(({ params, body }) => packaging.saveMaterial(params.id, body)));
router.post('/packaging/issues', read(({ user, body }) => packaging.issue(body, user)));
router.post('/packaging/issues/:id/cancel', manager, read(async ({ params, body, user }) => {
  await packaging.cancel(params.id, body.reason, user);
  return true;
}));
router.get('/report', manager, read(({ query }) => {
  if (query.kind && !['salary', 'expense'].includes(query.kind)) throw expenseError('Некорректный вид расхода');
  if (query.section && !expenses.expenseSections.includes(query.section)) throw expenseError('Некорректный раздел');
  return expenses.report(query.month, query.kind, query.section);
}));
router.post('/categories', manager, read(({ body }) => expenses.saveCategory(null, body)));
router.patch('/categories/:id', manager, read(({ params, body }) => expenses.saveCategory(params.id, body)));
router.get('/', read(({ user, query }) => {
  if (query.kind && !['salary', 'expense'].includes(query.kind)) throw expenseError('Некорректный вид расхода');
  if (query.section && !expenses.expenseSections.includes(query.section)) throw expenseError('Некорректный раздел');
  return expenses.list(user, query.month, query.kind, query.days === '30' ? 30 : 7, query.section, query.from, query.to);
}));
router.post('/', manager, read(async ({ user, body }) => ({ id: await expenses.save(null, body, user) })));
router.get('/:id', read(({ user, params }) => expenses.detail(params.id, user)));
router.patch('/:id', manager, read(async ({ user, params, body }) => ({ id: await expenses.save(params.id, body, user) })));
router.post('/:id/cancel', manager, read(({ user, params, body }) => expenses.cancel(params.id, null, body.reason, user)));
router.post('/:id/repeat-next', manager, read(async ({ user, params }) => ({ id: await expenses.repeatNext(params.id, user) })));
router.post('/:id/salary-adjustments', manager, read(({ user, params, body }) => schedules.adjustSalary(params.id, body, user)));
router.post('/:id/payments', checkExpense, uploadFile,
  read(async ({ user, params, body, file }) => ({ id: await expenses.addPayment(params.id, body, file, user) })));
router.post('/:id/payments/:itemId/cancel', manager,
  read(({ user, params, body }) => expenses.cancel(params.id, params.itemId, body.reason, user)));
router.post('/:id/files', manager, checkExpense, uploadFile,
  read(async ({ user, params, file }) => ({ id: await expenses.addAttachment(params.id, file, user) })));
router.get('/:id/files/:itemId', handle(async ({ user, params }, res) => {
  const file = await expenses.getAttachment(params.id, params.itemId, user);
  res.attachment(file.originalName).type('application/octet-stream').send(file.data);
}));

module.exports = router;
