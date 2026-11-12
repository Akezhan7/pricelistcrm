const { DataTypes, Op } = require('sequelize');

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const reference = (model) => ({ type: DataTypes.INTEGER, allowNull: false,
        references: { model, key: 'id' }, onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
      const timestamps = () => ({ created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } });
      await queryInterface.createTable('supplier_portal_accounts', {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        supplier_id: { ...reference('suppliers'), unique: true },
        login: { type: DataTypes.STRING(64), allowNull: false, unique: true },
        password_hash: { type: DataTypes.STRING(100), allowNull: false },
        is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        auth_version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        created_by: reference('users'), updated_by: reference('users'), ...timestamps(),
      }, { transaction });
      await queryInterface.createTable('supplier_order_requests', {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        order_id: reference('orders'), supplier_id: reference('suppliers'),
        revision: { type: DataTypes.INTEGER, allowNull: false },
        status: { type: DataTypes.STRING(24), allowNull: false },
        request_snapshot: { type: DataTypes.JSONB, allowNull: false },
        content_hash: { type: DataTypes.STRING(64), allowNull: false },
        response_snapshot: { type: DataTypes.JSONB, allowNull: true },
        accepted_snapshot: { type: DataTypes.JSONB, allowNull: true },
        published_by: reference('users'),
        responded_by: { ...reference('supplier_portal_accounts'), allowNull: true },
        decided_by: { ...reference('users'), allowNull: true },
        responded_at: { type: DataTypes.DATE, allowNull: true },
        decided_at: { type: DataTypes.DATE, allowNull: true },
        decision_reason: { type: DataTypes.TEXT, allowNull: true }, ...timestamps(),
        decision_history: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      }, { transaction });
      await queryInterface.addIndex('supplier_order_requests', ['order_id', 'revision'], {
        unique: true, name: 'supplier_request_revision_unique', transaction,
      });
      await queryInterface.addIndex('supplier_order_requests', ['order_id'], {
        unique: true, name: 'supplier_request_active_unique',
        where: { status: { [Op.in]: ['awaiting_supplier', 'awaiting_buyer'] } }, transaction,
      });
      await queryInterface.addIndex('supplier_order_requests', ['supplier_id', 'created_at'], { transaction });
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('supplier_order_requests', { transaction });
      await queryInterface.dropTable('supplier_portal_accounts', { transaction });
    });
  },
};
