const { DataTypes } = require('sequelize');

const table = 'supplier_response_notifications';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(table, {
        id: { type: DataTypes.UUID, primaryKey: true },
        request_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          unique: true,
          references: { model: 'supplier_order_requests', key: 'id' },
          onDelete: 'CASCADE',
        },
        payload: { type: DataTypes.JSONB, allowNull: false },
        available_at: { type: DataTypes.DATE, allowNull: false },
        delivered_at: { type: DataTypes.DATE, allowNull: true },
      }, { transaction });
      await queryInterface.addIndex(table, ['available_at', 'id'], {
        name: 'supplier_response_notifications_pending',
        where: { delivered_at: null },
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable(table);
  },
};
