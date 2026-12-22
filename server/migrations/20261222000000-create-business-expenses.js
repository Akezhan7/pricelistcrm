module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        CREATE TABLE business_expense_categories (
          id serial PRIMARY KEY,
          name varchar(120) NOT NULL,
          parent_id integer REFERENCES business_expense_categories(id) ON DELETE RESTRICT,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX business_expense_category_name
          ON business_expense_categories (coalesce(parent_id, 0), lower(name));
        INSERT INTO business_expense_categories (name) VALUES
          ('Аренда склада и офиса'), ('Интернет'), ('Подписки и сервисы'), ('Обучение и курсы'), ('Прочие расходы');

        CREATE TABLE business_expenses (
          id serial PRIMARY KEY,
          kind varchar(12) NOT NULL CHECK (kind IN ('salary', 'expense')),
          title varchar(160) NOT NULL,
          category_id integer REFERENCES business_expense_categories(id) ON DELETE RESTRICT,
          article_id integer REFERENCES business_expense_categories(id) ON DELETE RESTRICT,
          employee_id integer REFERENCES users(id) ON DELETE RESTRICT,
          payer_id integer REFERENCES users(id) ON DELETE SET NULL,
          period date,
          due_date date NOT NULL,
          amount numeric(12, 2) NOT NULL CHECK (amount > 0),
          note text,
          series_id uuid,
          recurrence_day smallint CHECK (recurrence_day BETWEEN 1 AND 31),
          cancelled_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CHECK ((kind = 'salary' AND employee_id IS NOT NULL AND period IS NOT NULL AND category_id IS NULL AND article_id IS NULL AND series_id IS NULL)
                 OR (kind = 'expense' AND employee_id IS NULL AND category_id IS NOT NULL)),
          CHECK (period IS NULL OR extract(day FROM period) = 1),
          CHECK ((series_id IS NULL AND recurrence_day IS NULL) OR
                 (series_id IS NOT NULL AND recurrence_day IS NOT NULL AND period IS NOT NULL))
        );
        CREATE INDEX business_expenses_payer ON business_expenses (payer_id);
        CREATE INDEX business_expenses_period_and_due_date ON business_expenses (period, due_date);
        CREATE UNIQUE INDEX business_salary_employee_period ON business_expenses (employee_id, period)
          WHERE kind = 'salary' AND cancelled_at IS NULL;
        CREATE UNIQUE INDEX business_expense_series_period ON business_expenses (series_id, period)
          WHERE series_id IS NOT NULL;

        CREATE TABLE business_expense_payments (
          id serial PRIMARY KEY,
          expense_id integer NOT NULL REFERENCES business_expenses(id) ON DELETE RESTRICT,
          request_id uuid NOT NULL,
          kind varchar(12) NOT NULL CHECK (kind IN ('payment', 'advance', 'final', 'other')),
          amount numeric(12, 2) NOT NULL CHECK (amount > 0),
          paid_at timestamptz NOT NULL,
          note text,
          cancelled_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (expense_id, request_id)
        );
        CREATE INDEX business_expense_payments_date ON business_expense_payments (paid_at) WHERE cancelled_at IS NULL;

        CREATE TABLE business_expense_files (
          id serial PRIMARY KEY,
          expense_id integer NOT NULL REFERENCES business_expenses(id) ON DELETE RESTRICT,
          payment_id integer REFERENCES business_expense_payments(id) ON DELETE RESTRICT,
          original_name varchar(255) NOT NULL,
          mime_type varchar(100) NOT NULL,
          data bytea NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX business_expense_files_expense ON business_expense_files (expense_id);

        CREATE TABLE business_expense_events (
          id serial PRIMARY KEY,
          expense_id integer NOT NULL REFERENCES business_expenses(id) ON DELETE RESTRICT,
          actor_id integer REFERENCES users(id) ON DELETE SET NULL,
          actor_name varchar(160) NOT NULL,
          action varchar(30) NOT NULL,
          note text,
          details jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX business_expense_events_expense ON business_expense_events (expense_id, created_at);
      `, { transaction });
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        LOCK TABLE business_expense_categories, business_expenses IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM business_expenses)
             OR (SELECT count(*) FROM business_expense_categories) <> 5
             OR EXISTS (SELECT 1 FROM business_expense_categories WHERE created_at <> updated_at)
          THEN RAISE EXCEPTION 'Business expenses contain data';
          END IF;
        END $$;
        DROP TABLE business_expense_events, business_expense_files, business_expense_payments,
          business_expenses, business_expense_categories;
      `, { transaction });
    });
  },
};
