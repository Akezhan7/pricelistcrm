function expenseError(message, status = 400, code) {
  return Object.assign(new Error(message), { status, code });
}

function money(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function decimal(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

function positiveAmount(value) {
  if (typeof value !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value) || money(value) === 0n) {
    throw expenseError('Укажите положительную сумму с точностью до двух знаков');
  }
  return decimal(money(value));
}

function isDay(value) {
  if (typeof value !== 'string' || !/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function nextMonth(day, desiredDay = 1) {
  const [year, month] = day.split('-').map(Number);
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(days, desiredDay))).toISOString().slice(0, 10);
}

function salaryDueDate(period, payDay) {
  const [year, month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return period.slice(0, 8) + String(Math.min(payDay, lastDay)).padStart(2, '0');
}

function expenseBalance(expense, paid, today) {
  const difference = money(expense.amount) - paid;
  const remaining = difference > 0n ? difference : 0n;
  const overpaid = difference < 0n ? -difference : 0n;
  const overdue = !expense.cancelledAt && remaining > 0n && expense.dueDate < today;
  const status = expense.cancelledAt ? 'cancelled'
    : remaining === 0n ? 'paid' : paid > 0n ? 'partial' : 'unpaid';
  return { paid: decimal(paid), remaining: decimal(remaining), overpaid: decimal(overpaid), overdue, status };
}

module.exports = { expenseError, money, decimal, positiveAmount, isDay, nextMonth, salaryDueDate, expenseBalance };
