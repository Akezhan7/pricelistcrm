const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const CollectorCashMovement = sequelize.define('CollectorCashMovement', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  requestId: { type: DataTypes.UUID, allowNull: false, unique: true },
  collectorId: { type: DataTypes.INTEGER, allowNull: false },
  day: { type: DataTypes.DATEONLY, allowNull: false },
  type: { type: DataTypes.STRING(12), allowNull: false, validate: { isIn: [['issue', 'return']] } },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, validate: { min: 0.01 } },
  createdBy: { type: DataTypes.INTEGER },
}, {
  tableName: 'collector_cash_movements',
  updatedAt: false,
  indexes: [{ name: 'collector_cash_movements_day_collector', fields: ['day', 'collector_id'] }],
});

module.exports = CollectorCashMovement;
