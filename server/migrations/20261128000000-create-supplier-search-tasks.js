const { DataTypes } = require('sequelize');

const table = 'supplier_search_tasks';

function reference(model, allowNull = true) {
  return {
    type: DataTypes.INTEGER,
    allowNull,
    references: { model, key: 'id' },
    onDelete: allowNull ? 'SET NULL' : 'RESTRICT',
  };
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(table, {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        product_id: reference('products', false),
        procurement_list_item_id: reference('procurement_list_items'),
        purchase_order_id: reference('orders'),
        source_supplier_request_id: reference('supplier_order_requests'),
        source_quantity: { type: DataTypes.INTEGER },
        source_product_variation_id: reference('product_variations'),
        created_by: reference('users'),
        promoted_at: { type: DataTypes.DATE },
        promoted_by: reference('users'),
        closed_at: { type: DataTypes.DATE },
        closed_by: reference('users'),
        created_at: { type: DataTypes.DATE, allowNull: false },
        updated_at: { type: DataTypes.DATE, allowNull: false },
      }, { transaction });
      await queryInterface.addIndex(table, ['product_id'], {
        name: 'supplier_search_tasks_open_product',
        unique: true,
        where: { closed_at: null },
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable(table);
  },
};
