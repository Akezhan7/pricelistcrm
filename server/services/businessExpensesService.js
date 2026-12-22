const { randomUUID } = require('node:crypto');
const { Op, QueryTypes } = require('sequelize');
const { sequelize, User } = require('../models');
const { Category, Expense, Payment, File, Event } = require('../models/BusinessExpenses');
const { currentWorkday, workdayFilters } = require('./collectorWorkdayService');
const { expenseError, money, decimal, positiveAmount, isDay, nextMonth, expenseBalance } = require('./businessExpenseRules');

const paymentKinds = { salary: ['advance', 'final', 'other'], expense: ['payment'] };
const incl = [
  { model: User, as: 'employee', attributes: ['id', 'name'] },
  { model: User, as: 'payer', attributes: ['id', 'name'] },
  { model: Category, as: 'category', attributes: ['id', 'name'] },
  { model: Category, as: 'article', attributes: ['id', 'name'] },
];
const fileAttributes = ['id', 'paymentId', 'originalName', 'mimeType', 'createdAt'];

const isManager = (user) => user.role === 'admin';
const scope = (user) => isManager(user) ? {} : { payerId: user.id };

function text(value, limit, required = false) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if ((required && !cleaned) || cleaned.length > limit) {
    throw expenseError(`Введите текст длиной до ${limit} символов`);
  }
  return cleaned || null;
}

function optionalId(value) {
  if (value === null || value === undefined || value === '') return null;
  if (!/^\d{1,10}$/.test(String(value)) || Number(value) < 1 || Number(value) > 2147483647) {
    throw expenseError('Некорректный идентификатор');
  }
  return Number(value);
}

async function findExpense(id, user, transaction) {
  const expense = await Expense.findOne({
    where: { ...scope(user), id }, transaction, ...(transaction && { lock: transaction.LOCK.UPDATE }),
  });
  if (!expense) throw expenseError('Обязательство не найдено', 404);
  return expense;
}

function assertOpen(expense) {
  if (expense.cancelledAt) throw expenseError('Обязательство отменено', 409);
}

async function totals(ids, transaction) {
  if (!ids.length) return new Map();
  const records = await Payment.findAll({
    attributes: ['expenseId', [sequelize.fn('SUM', sequelize.col('amount')), 'paid']],
    where: { expenseId: ids, cancelledAt: null }, group: ['expenseId'], raw: true, transaction,
  });
  return new Map(records.map(({ expenseId, paid }) => [expenseId, money(paid)]));
}

async function paidFor(expense, transaction) {
  return (await totals([expense.id], transaction)).get(expense.id) ?? 0n;
}

function history(expense, user, action, transaction, details = null, note = null) {
  return Event.create({ expenseId: expense.id, actorId: user.id, actorName: user.name, action, note, details }, { transaction });
}

function fileRow(expense, file, paymentId, transaction) {
  return File.create({
    expenseId: expense.id, paymentId, originalName: text(file.originalname, 255, true),
    mimeType: file.mimetype, data: file.buffer,
  }, { transaction });
}

async function inputFor(payload, previous, transaction) {
  const { kind, dueDate } = payload;
  if (!Object.hasOwn(paymentKinds, kind) || (previous && previous.kind !== kind)) throw expenseError('Некорректный вид расхода');
  if (!isDay(dueDate)) throw expenseError('Укажите дату плановой оплаты');
  const period = payload.period || null;
  if (period && (!isDay(period) || !period.endsWith('-01'))) throw expenseError('Укажите расчётный месяц');
  const amount = positiveAmount(payload.amount);
  const employeeId = kind === 'salary' ? optionalId(payload.employeeId) : null;
  const payerId = optionalId(payload.payerId);
  const categoryId = kind === 'expense' ? optionalId(payload.categoryId) : null;
  const articleId = categoryId ? optionalId(payload.articleId) : null;
  const repeating = kind === 'expense' && payload.repeating === true;
  if ((kind === 'salary' || repeating) && !period) throw expenseError('Укажите расчётный месяц');
  if (kind === 'salary' && !employeeId) throw expenseError('Выберите сотрудника');
  if (kind === 'expense' && !categoryId) throw expenseError('Выберите категорию');
  const [employee, payer, category, article] = await Promise.all([
    employeeId && User.findByPk(employeeId, { transaction }),
    payerId && User.findByPk(payerId, { transaction }),
    categoryId && Category.findOne({ where: { id: categoryId, parentId: null }, transaction }),
    articleId && Category.findOne({ where: { id: articleId, parentId: categoryId }, transaction }),
  ]);
  if (employeeId && (!employee || (!employee.isActive && previous?.employeeId !== employeeId))) throw expenseError('Сотрудник недоступен');
  if (payerId && !payer?.isActive) throw expenseError('Ответственный сотрудник недоступен');
  if ((categoryId && !category) || (articleId && !article)) throw expenseError('Проверьте категорию и статью расхода');
  const keepRecurrenceDay = previous?.dueDate === dueDate && previous.recurrenceDay;
  return {
    kind, dueDate, period, amount, employeeId, payerId, categoryId, articleId,
    title: kind === 'salary' ? 'Зарплата' : text(payload.title, 160, true),
    note: text(payload.note, 2000),
    seriesId: repeating ? previous?.seriesId ?? randomUUID() : null,
    recurrenceDay: repeating ? keepRecurrenceDay || Number(dueDate.slice(-2)) : null,
  };
}

function periodRange(month) {
  const start = `${month}-01`;
  if (!isDay(start)) throw expenseError('Некорректный месяц');
  return { start, end: nextMonth(start) };
}

async function list(user, month, kind, days) {
  const today = currentWorkday();
  const { start, end } = periodRange(month);
  const upcomingEnd = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  const dueInMonth = { [Op.gte]: start, [Op.lt]: end };
  const periodWhere = { [Op.or]: [{ period: start }, { period: null, dueDate: dueInMonth }] };
  const filters = { ...scope(user), ...(kind && { kind }) };
  const [records, paidThisMonth] = await Promise.all([
    Expense.findAll({
      where: { ...filters, [Op.or]: [periodWhere, { dueDate: dueInMonth },
        { cancelledAt: null, dueDate: { [Op.gte]: today, [Op.lt]: upcomingEnd } }] },
      include: incl, order: [['dueDate', 'ASC'], ['id', 'ASC']],
    }),
    Payment.findAll({
      attributes: [[sequelize.fn('SUM', sequelize.col('BusinessExpensePayment.amount')), 'paid']],
      where: { cancelledAt: null, paidAt: {
        [Op.gte]: workdayFilters(start, today).withinDay[Op.gte],
        [Op.lt]: workdayFilters(end, today).withinDay[Op.gte],
      } },
      include: [{ model: Expense, as: 'expense', attributes: [], required: true, where: { ...filters, cancelledAt: null } }],
      raw: true,
    }),
  ]);
  const actual = await totals(records.map(({ id }) => id));
  const rows = records.map((record) => ({
    ...record.get({ plain: true }), ...expenseBalance(record, actual.get(record.id) ?? 0n, today),
  }));
  const items = rows.filter(({ period, dueDate }) => period ? period === start : dueDate >= start && dueDate < end);
  const active = items.filter(({ status }) => status !== 'cancelled');
  const sum = (entries, field) => decimal(entries.reduce((total, row) => total + money(row[field]), 0n));
  return {
    today, items,
    summaries: {
      accrued: sum(active, 'amount'), paid: paidThisMonth[0]?.paid ?? '0.00',
      remaining: sum(active, 'remaining'), overdue: sum(active.filter((row) => row.overdue), 'remaining'),
    },
    calendar: rows.filter(({ dueDate }) => dueDate >= start && dueDate < end),
    upcoming: rows.filter(({ dueDate, status, remaining }) => status !== 'cancelled'
      && money(remaining) > 0n && dueDate >= today && dueDate < upcomingEnd),
  };
}

async function detail(id, user) {
  const row = await Expense.findOne({ where: { ...scope(user), id }, include: incl });
  if (!row) throw expenseError('Обязательство не найдено', 404);
  const [payments, files, events] = await Promise.all([
    Payment.findAll({ where: { expenseId: id }, order: [['paidAt', 'DESC'], ['id', 'DESC']] }),
    File.findAll({ where: { expenseId: id }, attributes: fileAttributes, order: [['id', 'ASC']] }),
    Event.findAll({
      where: { expenseId: id, ...(!isManager(user) && { action: ['payment_added', 'payment_cancelled', 'file_added'] }) },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
    }),
  ]);
  const paid = payments.reduce((total, item) => item.cancelledAt ? total : total + money(item.amount), 0n);
  return { ...row.get({ plain: true }), ...expenseBalance(row, paid, currentWorkday()), payments, files, events };
}

async function save(id, payload, user) {
  return sequelize.transaction(async (transaction) => {
    const existing = id ? await findExpense(id, user, transaction) : null;
    if (existing) assertOpen(existing);
    const values = await inputFor(payload, existing, transaction);
    if (!existing) {
      const created = await Expense.create(values, { transaction });
      await history(created, user, 'created', transaction, { after: values });
      return created.id;
    }
    const before = existing.get({ plain: true });
    if (await Payment.count({ where: { expenseId: existing.id }, transaction })) {
      const paid = await paidFor(existing, transaction);
      if (before.employeeId !== values.employeeId || before.period !== values.period) {
        throw expenseError('После первой выплаты сотрудник и расчётный месяц зафиксированы', 409);
      }
      if (money(values.amount) !== money(before.amount) && money(values.amount) < paid) {
        throw expenseError('Новая сумма меньше уже выплаченной', 409);
      }
    }
    await existing.update(values, { transaction });
    await history(existing, user, 'updated', transaction, { before, after: existing.get({ plain: true }) });
    return existing.id;
  });
}

async function addPayment(id, payload, receipt, user) {
  const amount = positiveAmount(payload.amount);
  const requestId = payload.requestId;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw expenseError('Некорректный идентификатор платежа');
  }
  const inputDate = payload.paidAt;
  const paidAt = new Date(inputDate);
  if (typeof inputDate !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(inputDate)
    || !isDay(inputDate.slice(0, 10)) || !/(Z|[+-]\d{2}:\d{2})$/.test(inputDate)
    || !Number.isFinite(paidAt.getTime()) || paidAt > new Date()) throw expenseError('Укажите фактическую дату и время оплаты');
  const note = text(payload.note, 2000);
  return sequelize.transaction(async (transaction) => {
    const expense = await findExpense(id, user, transaction);
    const duplicate = await Payment.findOne({ where: { expenseId: id, requestId }, transaction });
    if (duplicate) {
      if (duplicate.kind !== payload.kind || money(duplicate.amount) !== money(amount)
        || duplicate.paidAt.getTime() !== paidAt.getTime() || duplicate.note !== note) {
        throw expenseError('Идентификатор уже использован для другой оплаты', 409);
      }
      const savedFile = await File.findOne({ where: { expenseId: id, paymentId: duplicate.id }, transaction });
      if (Boolean(savedFile) !== Boolean(receipt) || (receipt
        && (savedFile.originalName !== receipt.originalname || !savedFile.data.equals(receipt.buffer)))) {
        throw expenseError('Оплата уже сохранена с другим вложением', 409);
      }
      return duplicate.id;
    }
    assertOpen(expense);
    if (!paymentKinds[expense.kind].includes(payload.kind)) throw expenseError('Выберите тип выплаты');
    const { remaining } = expenseBalance(expense, await paidFor(expense, transaction), currentWorkday());
    if (money(amount) > money(remaining) && (!isManager(user) || payload.confirmedRemaining !== remaining)) {
      const error = expenseError(isManager(user) ? 'Сумма превышает остаток. Подтвердите переплату.'
        : 'Переплату может подтвердить только руководитель', 409, 'OVERPAYMENT');
      throw Object.assign(error, { remaining });
    }
    const payment = await Payment.create({ expenseId: id, requestId, amount, paidAt, note, kind: payload.kind }, { transaction });
    if (receipt) await fileRow(expense, receipt, payment.id, transaction);
    await history(expense, user, 'payment_added', transaction, { paymentId: payment.id, amount, kind: payment.kind, paidAt });
    return payment.id;
  });
}

async function cancel(id, paymentId, reason, user) {
  const note = text(reason, 500, true);
  await sequelize.transaction(async (transaction) => {
    const expense = await findExpense(id, user, transaction);
    if (paymentId) {
      const payment = await Payment.findOne({ where: { id: paymentId, expenseId: id }, transaction });
      if (!payment) throw expenseError('Оплата не найдена', 404);
      if (payment.cancelledAt) return;
      await payment.update({ cancelledAt: new Date() }, { transaction });
      await history(expense, user, 'payment_cancelled', transaction, { paymentId, amount: payment.amount }, note);
    } else {
      if (expense.cancelledAt) return;
      if (await paidFor(expense, transaction) > 0n) throw expenseError('Сначала отмените действующие оплаты', 409);
      await expense.update({ cancelledAt: new Date() }, { transaction });
      await history(expense, user, 'cancelled', transaction, null, note);
    }
  });
}

async function repeatNext(id, user) {
  return sequelize.transaction(async (transaction) => {
    const expense = await findExpense(id, user, transaction);
    assertOpen(expense);
    if (!expense.seriesId) throw expenseError('Расход не является повторяющимся');
    const period = nextMonth(expense.period);
    const existing = await Expense.findOne({ where: { seriesId: expense.seriesId, period }, transaction });
    if (existing) return existing.id;
    const { kind, title, categoryId, articleId, payerId, amount, note, seriesId, recurrenceDay } = expense;
    const dueDate = nextMonth(expense.dueDate, recurrenceDay);
    const repeated = await Expense.create({
      kind, title, categoryId, articleId, payerId, amount, note, seriesId, recurrenceDay, period, dueDate,
    }, { transaction });
    await history(repeated, user, 'repeated', transaction, { from: expense.id, amount, period, dueDate });
    return repeated.id;
  });
}

async function addAttachment(id, file, user) {
  if (!file) throw expenseError('Выберите файл');
  return sequelize.transaction(async (transaction) => {
    const expense = await findExpense(id, user, transaction);
    assertOpen(expense);
    const attachment = await fileRow(expense, file, null, transaction);
    await history(expense, user, 'file_added', transaction, { fileId: attachment.id, name: attachment.originalName });
    return attachment.id;
  });
}

async function getAttachment(id, fileId, user) {
  await findExpense(id, user);
  const attachment = await File.findOne({ where: { id: fileId, expenseId: id } });
  if (!attachment) throw expenseError('Файл не найден', 404);
  return attachment;
}

async function directory() {
  const [categories, employees] = await Promise.all([
    Category.findAll({ attributes: ['id', 'name', 'parentId'], order: [['name', 'ASC']] }),
    User.findAll({ where: { isActive: true }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
  ]);
  return { categories, employees };
}

async function report(month, kind) {
  const { start, end } = periodRange(month);
  const first = new Date(start + 'T00:00:00Z');
  first.setUTCMonth(first.getUTCMonth() - 11);
  const firstDay = first.toISOString().slice(0, 10);
  const [data, payments] = await Promise.all([sequelize.query(`
    SELECT to_char(timezone('Asia/Qyzylorda', payment.paid_at), 'YYYY-MM') AS month,
      expense.kind, category.id AS "categoryId", category.name AS category, sum(payment.amount) AS paid
    FROM business_expense_payments payment
    JOIN business_expenses expense ON expense.id = payment.expense_id
    LEFT JOIN business_expense_categories category ON category.id = expense.category_id
    WHERE payment.cancelled_at IS NULL AND expense.cancelled_at IS NULL
      AND (CAST(:kind AS text) IS NULL OR expense.kind = :kind)
      AND payment.paid_at >= :first AND payment.paid_at < :end
    GROUP BY 1, expense.kind, category.id, category.name
  `, { type: QueryTypes.SELECT, replacements: {
    kind: kind || null, first: firstDay + 'T00:00:00+05:00', end: end + 'T00:00:00+05:00',
  } }), Payment.findAll({
    attributes: ['id', 'amount', 'paidAt'],
    where: { cancelledAt: null, paidAt: { [Op.gte]: new Date(start + 'T00:00:00+05:00'), [Op.lt]: new Date(end + 'T00:00:00+05:00') } },
    include: [{
      model: Expense, as: 'expense', attributes: ['id', 'kind', 'title', 'categoryId'], required: true,
      where: { cancelledAt: null, ...(kind && { kind }) }, include: [{ model: User, as: 'employee', attributes: ['name'] }],
    }],
    order: [['paidAt', 'DESC'], ['id', 'DESC']],
  })]);
  const paidByMonth = new Map();
  for (const row of data) paidByMonth.set(row.month, (paidByMonth.get(row.month) ?? 0n) + money(row.paid));
  const months = [];
  for (let date = firstDay; date < end; date = nextMonth(date)) {
    const key = date.slice(0, 7);
    months.push({ month: key, paid: decimal(paidByMonth.get(key) ?? 0n) });
  }
  const categories = data.filter((row) => row.month === month)
    .map((row) => ({ id: row.categoryId, name: row.kind === 'salary' ? 'Заработная плата' : row.category, paid: row.paid }));
  return { months, categories, payments };
}

async function saveCategory(id, body) {
  const name = text(body.name, 120, true);
  if (id) {
    const found = await Category.findByPk(id);
    if (!found) throw expenseError('Категория или статья не найдена', 404);
    await found.update({ name });
    return found;
  }
  const parentId = optionalId(body.parentId);
  if (parentId && !await Category.findOne({ where: { id: parentId, parentId: null } })) {
    throw expenseError('Выберите раздел для статьи');
  }
  return Category.create({ name, parentId });
}

module.exports = { findExpense, list, detail, save, addPayment, cancel, repeatNext, addAttachment, getAttachment, directory, report, saveCategory };
