const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

module.exports = sequelize.define('SupplierPriceRequest', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  supplierId: { type: DataTypes.INTEGER, allowNull: false },
  items: { type: DataTypes.JSONB, allowNull: false },
  response: { type: DataTypes.JSONB, allowNull: true },
  approvedItems: { type: DataTypes.JSONB, allowNull: true },
  createdBy: { type: DataTypes.INTEGER, allowNull: false },
  respondedBy: { type: DataTypes.INTEGER, allowNull: true },
  approvedBy: { type: DataTypes.INTEGER, allowNull: true },
  respondedAt: { type: DataTypes.DATE, allowNull: true },
  approvedAt: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'supplier_price_requests' });
