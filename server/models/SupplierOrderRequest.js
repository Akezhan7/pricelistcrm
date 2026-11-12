const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('SupplierOrderRequest', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  orderId: { type: DataTypes.INTEGER, allowNull: false },
  supplierId: { type: DataTypes.INTEGER, allowNull: false },
  revision: { type: DataTypes.INTEGER, allowNull: false },
  status: { type: DataTypes.STRING(24), allowNull: false },
  requestSnapshot: { type: DataTypes.JSONB, allowNull: false },
  contentHash: { type: DataTypes.STRING(64), allowNull: false },
  responseSnapshot: { type: DataTypes.JSONB, allowNull: true },
  acceptedSnapshot: { type: DataTypes.JSONB, allowNull: true },
  publishedBy: { type: DataTypes.INTEGER, allowNull: false },
  respondedBy: { type: DataTypes.INTEGER, allowNull: true },
  decidedBy: { type: DataTypes.INTEGER, allowNull: true },
  respondedAt: { type: DataTypes.DATE, allowNull: true },
  decidedAt: { type: DataTypes.DATE, allowNull: true },
  decisionReason: { type: DataTypes.TEXT, allowNull: true },
  decisionHistory: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
}, { tableName: 'supplier_order_requests' });
