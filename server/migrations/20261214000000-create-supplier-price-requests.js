const { DataTypes } = require('sequelize');

const table = 'supplier_price_requests';
const reference = (model, allowNull = false) => ({
  type: DataTypes.INTEGER,
  allowNull,
  references: { model, key: 'id' },
  onDelete: 'RESTRICT',
  onUpdate: 'CASCADE',
});

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(table, {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        supplier_id: reference('suppliers'),
        items: { type: DataTypes.JSONB, allowNull: false },
        response: { type: DataTypes.JSONB, allowNull: true },
        approved_items: { type: DataTypes.JSONB, allowNull: true },
        created_by: reference('users'),
        responded_by: reference('supplier_portal_accounts', true),
        approved_by: reference('users', true),
        responded_at: { type: DataTypes.DATE, allowNull: true },
        approved_at: { type: DataTypes.DATE, allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false },
        updated_at: { type: DataTypes.DATE, allowNull: false },
      }, { transaction });
      await queryInterface.addIndex(table, ['supplier_id', 'id'], { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable(table);
  },
};
