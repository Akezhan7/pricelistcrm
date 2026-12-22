const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const User = require('./User');

const Category = sequelize.define('BusinessExpenseCategory', {
  name: DataTypes.STRING(120),
  parentId: DataTypes.INTEGER,
}, { tableName: 'business_expense_categories' });

const Expense = sequelize.define('BusinessExpense', {
  kind: DataTypes.STRING(12),
  title: DataTypes.STRING(160),
  categoryId: DataTypes.INTEGER,
  articleId: DataTypes.INTEGER,
  employeeId: DataTypes.INTEGER,
  payerId: DataTypes.INTEGER,
  period: DataTypes.DATEONLY,
  dueDate: DataTypes.DATEONLY,
  amount: DataTypes.DECIMAL(12, 2),
  note: DataTypes.TEXT,
  seriesId: DataTypes.UUID,
  recurrenceDay: DataTypes.SMALLINT,
  cancelledAt: DataTypes.DATE,
}, { tableName: 'business_expenses' });

const Payment = sequelize.define('BusinessExpensePayment', {
  expenseId: DataTypes.INTEGER,
  requestId: DataTypes.UUID,
  kind: DataTypes.STRING(12),
  amount: DataTypes.DECIMAL(12, 2),
  paidAt: DataTypes.DATE,
  note: DataTypes.TEXT,
  cancelledAt: DataTypes.DATE,
}, { tableName: 'business_expense_payments', updatedAt: false });

const File = sequelize.define('BusinessExpenseFile', {
  expenseId: DataTypes.INTEGER,
  paymentId: DataTypes.INTEGER,
  originalName: DataTypes.STRING(255),
  mimeType: DataTypes.STRING(100),
  data: DataTypes.BLOB,
}, { tableName: 'business_expense_files', updatedAt: false });

const Event = sequelize.define('BusinessExpenseEvent', {
  expenseId: DataTypes.INTEGER,
  actorId: DataTypes.INTEGER,
  actorName: DataTypes.STRING(160),
  action: DataTypes.STRING(30),
  note: DataTypes.TEXT,
  details: DataTypes.JSONB,
}, { tableName: 'business_expense_events', updatedAt: false });

Expense.belongsTo(User, { as: 'employee', foreignKey: 'employeeId', constraints: false });
Expense.belongsTo(User, { as: 'payer', foreignKey: 'payerId', constraints: false });
Expense.belongsTo(Category, { as: 'category', foreignKey: 'categoryId', constraints: false });
Expense.belongsTo(Category, { as: 'article', foreignKey: 'articleId', constraints: false });
Payment.belongsTo(Expense, { as: 'expense', foreignKey: 'expenseId', constraints: false });

module.exports = { Category, Expense, Payment, File, Event };
