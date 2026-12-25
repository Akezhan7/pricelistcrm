module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        CREATE TABLE business_salary_profiles (
          id serial PRIMARY KEY,
          name varchar(120) NOT NULL,
          user_id integer REFERENCES users(id) ON DELETE SET NULL,
          base_amount numeric(12,2) NOT NULL CHECK (base_amount > 0),
          start_month date NOT NULL CHECK (EXTRACT(DAY FROM start_month) = 1),
          pay_day smallint NOT NULL CHECK (pay_day BETWEEN 1 AND 31),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX business_salary_profiles_user ON business_salary_profiles(user_id) WHERE user_id IS NOT NULL;

        ALTER TABLE business_expenses
          ADD COLUMN section varchar(12) NOT NULL DEFAULT 'other' CHECK (section IN ('salary','warehouse','services','delivery','other')),
          ADD COLUMN salary_profile_id integer REFERENCES business_salary_profiles(id) ON DELETE RESTRICT,
          ADD COLUMN salary_base numeric(12,2),
          ADD COLUMN bonus numeric(12,2) NOT NULL DEFAULT 0 CHECK (bonus >= 0),
          ADD COLUMN deduction numeric(12,2) NOT NULL DEFAULT 0 CHECK (deduction >= 0),
          ADD COLUMN recipient varchar(160),
          ADD COLUMN delivery_type varchar(16) CHECK (delivery_type IN ('supplier','customer','express','exchange')),
          ADD COLUMN delivery_route varchar(200),
          ADD COLUMN advanced_by integer REFERENCES users(id) ON DELETE RESTRICT,
          ADD COLUMN recurrence_enabled boolean NOT NULL DEFAULT false;
        UPDATE business_expenses e SET section = CASE
          WHEN c.name = 'Аренда склада и офиса' THEN 'warehouse'
          WHEN c.name IN ('Интернет', 'Подписки и сервисы') THEN 'services'
          ELSE 'other' END
        FROM business_expense_categories c
        WHERE e.kind = 'expense' AND e.category_id = c.id;
        UPDATE business_expenses SET section = 'salary', salary_base = amount WHERE kind = 'salary';
        UPDATE business_expenses SET recurrence_enabled = true WHERE series_id IS NOT NULL;
        INSERT INTO business_expense_categories (name) VALUES ('Доставка') ON CONFLICT DO NOTHING;
        DO $$ DECLARE old_name text; BEGIN
          SELECT conname INTO STRICT old_name FROM pg_constraint
          WHERE conrelid = 'business_expenses'::regclass AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%employee_id IS NOT NULL%';
          EXECUTE format('ALTER TABLE business_expenses DROP CONSTRAINT %I', old_name);
        END $$;
        ALTER TABLE business_expenses ADD CONSTRAINT business_expense_kind_details CHECK (
          (kind = 'salary' AND (employee_id IS NOT NULL OR salary_profile_id IS NOT NULL)
            AND period IS NOT NULL AND category_id IS NULL AND article_id IS NULL AND series_id IS NULL AND section = 'salary')
          OR (kind = 'expense' AND employee_id IS NULL AND salary_profile_id IS NULL
            AND category_id IS NOT NULL AND section <> 'salary')
        );
        ALTER TABLE business_expenses DROP CONSTRAINT business_expenses_amount_check;
        ALTER TABLE business_expenses ADD CONSTRAINT business_expenses_amount_check
          CHECK (amount > 0 OR (kind = 'salary' AND amount = 0));
        CREATE UNIQUE INDEX business_salary_profile_period ON business_expenses(salary_profile_id, period)
          WHERE salary_profile_id IS NOT NULL;
        CREATE INDEX business_expenses_section_period ON business_expenses(section, period);

        CREATE TABLE business_packaging_materials (
          id serial PRIMARY KEY,
          product_id integer NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
          unit varchar(8) NOT NULL CHECK (unit IN ('piece','meter','roll')),
          unit_cost numeric(12,2) NOT NULL CHECK (unit_cost > 0),
          active boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE(product_id, unit)
        );
        CREATE TABLE business_packaging_issues (
          id serial PRIMARY KEY,
          request_id uuid NOT NULL,
          material_id integer NOT NULL REFERENCES business_packaging_materials(id) ON DELETE RESTRICT,
          material_name varchar(255) NOT NULL,
          unit varchar(8) NOT NULL,
          quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
          unit_cost numeric(12,2) NOT NULL,
          cost numeric(15,2) NOT NULL,
          actor_id integer REFERENCES users(id) ON DELETE SET NULL,
          actor_name varchar(160) NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          cancelled_at timestamptz,
          cancelled_by varchar(160),
          cancel_reason text,
          UNIQUE(request_id, material_id)
        );
        CREATE INDEX business_packaging_issues_date ON business_packaging_issues(created_at);
      `, { transaction });
    });
  },
  async down() {
    throw new Error('Откат схемы расходов требует сохранения новых финансовых записей');
  },
};
