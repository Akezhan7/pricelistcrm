const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const User = require('./User');
const Product = require('./Product');

const SalaryProfile = sequelize.define('BusinessSalaryProfile', {
  name: DataTypes.STRING(120),
  userId: DataTypes.INTEGER,
  baseAmount: DataTypes.DECIMAL(12, 2),
  startMonth: DataTypes.DATEONLY,
  payDay: DataTypes.SMALLINT,
}, { tableName: 'business_salary_profiles' });

const Category = sequelize.define('BusinessExpenseCategory', {
  name: DataTypes.STRING(120),
  parentId: DataTypes.INTEGER,
}, { tableName: 'business_expense_categories' });

const Expense = sequelize.define('BusinessExpense', {
  kind: DataTypes.STRING(12),
  section: { type: DataTypes.STRING(12), defaultValue: 'other' },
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
  recurrenceEnabled: { type: DataTypes.BOOLEAN, defaultValue: false },
  salaryProfileId: DataTypes.INTEGER,
  salaryBase: DataTypes.DECIMAL(12, 2),
  bonus: { type: DataTypes.DECIMAL(12, 2), defaultValue: '0.00' },
  deduction: { type: DataTypes.DECIMAL(12, 2), defaultValue: '0.00' },
  recipient: DataTypes.STRING(160),
  deliveryType: DataTypes.STRING(16),
  deliveryRoute: DataTypes.STRING(200),
  advancedBy: DataTypes.INTEGER,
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
Expense.belongsTo(User, { as: 'advancePayer', foreignKey: 'advancedBy', constraints: false });
Expense.belongsTo(SalaryProfile, { as: 'salaryProfile', foreignKey: 'salaryProfileId', constraints: false });
Expense.belongsTo(User, { as: 'payer', foreignKey: 'payerId', constraints: false });
Expense.belongsTo(Category, { as: 'category', foreignKey: 'categoryId', constraints: false });
Expense.belongsTo(Category, { as: 'article', foreignKey: 'articleId', constraints: false });
Payment.belongsTo(Expense, { as: 'expense', foreignKey: 'expenseId', constraints: false });

const PackagingMaterial = sequelize.define('BusinessPackagingMaterial', {
  productId: DataTypes.INTEGER,
  unit: DataTypes.STRING(8),
  unitCost: DataTypes.DECIMAL(12, 2),
  active: { type: DataTypes.BOOLEAN, defaultValue: true },
}, { tableName: 'business_packaging_materials' });
PackagingMaterial.belongsTo(Product, { as: 'product', foreignKey: 'productId', constraints: false });

const PackagingIssue = sequelize.define('BusinessPackagingIssue', {
  requestId: DataTypes.UUID,
  materialId: DataTypes.INTEGER,
  materialName: DataTypes.STRING(255),
  unit: DataTypes.STRING(8),
  quantity: DataTypes.DECIMAL(12, 3),
  unitCost: DataTypes.DECIMAL(12, 2),
  cost: DataTypes.DECIMAL(15, 2),
  actorId: DataTypes.INTEGER,
  actorName: DataTypes.STRING(160),
  cancelledAt: DataTypes.DATE,
  cancelledBy: DataTypes.STRING(160),
  cancelReason: DataTypes.TEXT,
}, { tableName: 'business_packaging_issues', updatedAt: false });

module.exports = { Category, Expense, Payment, File, Event, SalaryProfile, PackagingMaterial, PackagingIssue };
