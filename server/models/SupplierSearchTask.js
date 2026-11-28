const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const SupplierSearchTask = sequelize.define('SupplierSearchTask', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  productId: { type: DataTypes.INTEGER, allowNull: false },
  procurementListItemId: { type: DataTypes.INTEGER },
  purchaseOrderId: { type: DataTypes.INTEGER },
  sourceSupplierRequestId: { type: DataTypes.INTEGER },
  sourceQuantity: { type: DataTypes.INTEGER },
  sourceProductVariationId: { type: DataTypes.INTEGER },
  createdBy: { type: DataTypes.INTEGER },
  promotedAt: { type: DataTypes.DATE },
  promotedBy: { type: DataTypes.INTEGER },
  closedAt: { type: DataTypes.DATE },
  closedBy: { type: DataTypes.INTEGER },
}, {
  tableName: 'supplier_search_tasks',
  indexes: [{
    name: 'supplier_search_tasks_open_product',
    unique: true,
    fields: ['product_id'],
    where: { closed_at: null },
  }],
});

module.exports = SupplierSearchTask;
