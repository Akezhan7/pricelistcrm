module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TABLE supplier_portal_accounts
      ALTER COLUMN login DROP NOT NULL,
      ALTER COLUMN password_hash DROP NOT NULL`);
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const [rows] = await queryInterface.sequelize.query(`SELECT EXISTS (
        SELECT 1 FROM supplier_portal_accounts WHERE login IS NULL OR password_hash IS NULL
      ) AS has_passwordless`, { transaction });
      if (rows[0].has_passwordless) {
        throw new Error('Нельзя отменить миграцию: существуют кабинеты поставщиков без логина и пароля');
      }
      await queryInterface.sequelize.query(`ALTER TABLE supplier_portal_accounts
        ALTER COLUMN login SET NOT NULL,
        ALTER COLUMN password_hash SET NOT NULL`, { transaction });
    });
  },
};
