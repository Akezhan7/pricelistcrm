const { DataTypes, Op } = require('sequelize');

const table = 'collector_cash_movements';
const paymentIndex = 'payments_collector_task_unique';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(table, {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        request_id: { type: DataTypes.UUID, allowNull: false, unique: true },
        collector_id: {
          type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT',
        },
        day: { type: DataTypes.DATEONLY, allowNull: false },
        type: { type: DataTypes.STRING(12), allowNull: false },
        amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
        created_by: { type: DataTypes.INTEGER, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
        created_at: { type: DataTypes.DATE, allowNull: false },
      }, { transaction });
      await queryInterface.addIndex(table, ['day', 'collector_id'], {
        name: 'collector_cash_movements_day_collector', transaction,
      });
      await queryInterface.addColumn('payments', 'collector_task_id', {
        type: DataTypes.INTEGER,
        references: { model: 'collector_tasks', key: 'id' },
        onDelete: 'SET NULL',
      }, { transaction });
      await queryInterface.addIndex('payments', ['collector_task_id'], {
        name: paymentIndex, unique: true, where: { collector_task_id: { [Op.ne]: null } }, transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeIndex('payments', paymentIndex, { transaction });
      await queryInterface.removeColumn('payments', 'collector_task_id', { transaction });
      await queryInterface.dropTable(table, { transaction });
    });
  },
};
