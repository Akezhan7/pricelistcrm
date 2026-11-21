const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('SupplierResponseNotification', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  requestId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  payload: { type: DataTypes.JSONB, allowNull: false },
  availableAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  deliveredAt: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'supplier_response_notifications', timestamps: false });
