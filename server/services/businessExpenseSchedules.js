const { Op } = require('sequelize');
const { sequelize, User } = require('../models');
const { Expense, SalaryProfile, Event } = require('../models/BusinessExpenses');
const { currentWorkday } = require('./collectorWorkdayService');
const { expenseError, positiveAmount, money, decimal, isDay, nextMonth } = require('./businessExpenseRules');
const { text, optionalId, history, findExpense, assertOpen, paidFor, lockSchedule } = require('./businessExpensesService');

const systemActor = { id: null, name: 'Автоматическое начисление' };
const currentMonth = () => currentWorkday().slice(0, 7) + '-01';

function dueDate(month, payDay) {
  const days = new Date(Date.parse(nextMonth(month) + 'T00:00:00Z') - 86400000).getUTCDate();
  return month.slice(0, 8) + String(Math.min(payDay, days)).padStart(2, '0');
}

async function generateSalary(profile, month, transaction) {
  const previous = await Expense.findOne({
    where: { salaryProfileId: profile.id }, order: [['period', 'DESC']], transaction,
  });
  for (let period = previous ? nextMonth(previous.period) : profile.startMonth; period <= month; period = nextMonth(period)) {
    const existing = profile.userId && await Expense.findOne({
      where: { kind: 'salary', employeeId: profile.userId, period, cancelledAt: null }, transaction,
    });
    if (existing) {
      if (!existing.salaryProfileId) await existing.update({ salaryProfileId: profile.id }, { transaction });
      continue;
    }
    const row = await Expense.create({
      kind: 'salary', section: 'salary', title: 'Зарплата', employeeId: profile.userId, salaryProfileId: profile.id,
      period, dueDate: dueDate(period, profile.payDay), amount: profile.baseAmount, salaryBase: profile.baseAmount,
    }, { transaction });
    await history(row, systemActor, 'created', transaction, { period, amount: row.amount });
  }
}

async function saveProfile(id, input) {
  const name = text(input.name, 120, true);
  const baseAmount = positiveAmount(input.baseAmount);
  const userId = optionalId(input.userId);
  const { startMonth } = input;
  const payDay = Number(input.payDay);
  if (!isDay(startMonth) || !startMonth.endsWith('-01')) throw expenseError('Укажите месяц начала начислений');
  if (!Number.isInteger(payDay) || payDay < 1 || payDay > 31) throw expenseError('Укажите день выплаты от 1 до 31');
  return sequelize.transaction(async (transaction) => {
    await lockSchedule(transaction);
    if (userId && !await User.findOne({ where: { id: userId, isActive: true }, transaction })) throw expenseError('Сотрудник недоступен');
    if (!id) {
      const profile = await SalaryProfile.create({ name, baseAmount, userId, startMonth, payDay }, { transaction });
      await generateSalary(profile, currentMonth(), transaction);
      return profile;
    }
    const profile = await SalaryProfile.findByPk(id, { transaction });
    if (!profile) throw expenseError('Сотрудник не найден', 404);
    if (await Expense.count({ where: { salaryProfileId: id }, transaction })
      && (profile.startMonth !== startMonth || profile.userId !== userId)) {
      throw expenseError('После начисления начало и связь с аккаунтом зафиксированы', 409);
    }
    return profile.update({ name, baseAmount, userId, startMonth, payDay }, { transaction });
  });
}

async function adjustSalary(id, input, user) {
  if (!['bonus', 'deduction'].includes(input.kind)) throw expenseError('Выберите премию или удержание');
  const note = text(input.note, 500, input.kind === 'deduction');
  const delta = money(positiveAmount(input.amount));
  const requestId = input.requestId;
  if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) throw expenseError('Некорректный идентификатор операции');
  return sequelize.transaction(async (transaction) => {
    const row = await findExpense(id, user, transaction);
    assertOpen(row);
    if (row.kind !== 'salary') throw expenseError('Корректировки доступны для зарплаты');
    const existing = await Event.findOne({ where: {
      expenseId: id, action: 'salary_adjustment', details: { [Op.contains]: { requestId } },
    }, transaction });
    if (existing) {
      if (existing.details.kind !== input.kind || existing.details.amount !== decimal(delta) || existing.note !== note) {
        throw expenseError('Идентификатор использован для другой корректировки', 409);
      }
      return { id: row.id };
    }
    const base = row.salaryBase ?? row.amount;
    const amount = money(row.amount) + (input.kind === 'bonus' ? delta : -delta);
    if (amount < await paidFor(row, transaction)) throw expenseError('Начисление меньше уже выплаченной суммы', 409);
    if (amount >= 1000000000000n) throw expenseError('Начисление превышает допустимую сумму');
    await row.update({ salaryBase: base, amount: decimal(amount), [input.kind]: decimal(money(row[input.kind]) + delta) }, { transaction });
    await history(row, user, 'salary_adjustment', transaction, { requestId, kind: input.kind, amount: decimal(delta) }, note);
    return { id: row.id };
  });
}

async function generateCurrent() {
  const month = currentMonth();
  return sequelize.transaction(async (transaction) => {
    await lockSchedule(transaction);
    const profiles = await SalaryProfile.findAll({ where: { startMonth: { [Op.lte]: month } }, transaction });
    for (const profile of profiles) await generateSalary(profile, month, transaction);

    const series = await Expense.findAll({
      where: { seriesId: { [Op.ne]: null } },
      order: [['seriesId', 'ASC'], ['period', 'DESC']], transaction,
    });
    const handled = new Set();
    for (const last of series) {
      if (handled.has(last.seriesId)) continue;
      handled.add(last.seriesId);
      if (!last.recurrenceEnabled) continue;
      for (let period = nextMonth(last.period), date = nextMonth(last.dueDate, last.recurrenceDay);
        period <= month; period = nextMonth(period), date = nextMonth(date, last.recurrenceDay)) {
        const row = await Expense.create({
          kind: last.kind, section: last.section, title: last.title, categoryId: last.categoryId,
          articleId: last.articleId, amount: last.amount, note: last.note, recipient: last.recipient,
          seriesId: last.seriesId, recurrenceDay: last.recurrenceDay, recurrenceEnabled: true, period, dueDate: date,
        }, { transaction });
        await history(row, systemActor, 'repeated', transaction, { from: last.id, period, amount: row.amount });
      }
    }
  });
}

module.exports = { adjustSalary, saveProfile, generateCurrent };
