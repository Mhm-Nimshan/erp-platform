-- CreateTable
CREATE TABLE "salary_components" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "calc_type" TEXT NOT NULL DEFAULT 'fixed',
    "default_value" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "is_taxable" BOOLEAN NOT NULL DEFAULT true,
    "is_statutory_base" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "salary_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structures" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "salary_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "structure_id" UUID NOT NULL,
    "component_id" UUID NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "salary_structure_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_salaries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "structure_id" UUID NOT NULL,
    "basic_salary" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "overrides" JSONB NOT NULL DEFAULT '[]',
    "reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "employee_salaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rule_type" TEXT NOT NULL,
    "rate_percent" DECIMAL(9,6),
    "brackets" JSONB NOT NULL DEFAULT '[]',
    "base_type" TEXT NOT NULL DEFAULT 'statutory_base',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "is_demo_seed" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "statutory_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "run_no" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "pay_date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "posting_status" TEXT NOT NULL DEFAULT 'none',
    "posted_journal_id" UUID,
    "workflow_instance_id" UUID,
    "total_gross" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_deductions" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_net" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_employer_contrib" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "approved_at" TIMESTAMPTZ,
    "approved_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "payslip_no" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "working_days" INTEGER NOT NULL DEFAULT 0,
    "unpaid_leave_days" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "basic_salary" DECIMAL(19,4) NOT NULL,
    "overtime_pay" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "bonus_pay" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unpaid_leave_deduction" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "gross_pay" DECIMAL(19,4) NOT NULL,
    "total_deductions" DECIMAL(19,4) NOT NULL,
    "net_pay" DECIMAL(19,4) NOT NULL,
    "employer_contrib" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "salary_components_company_id_code_key" ON "salary_components"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structures_company_id_code_key" ON "salary_structures"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structure_lines_structure_id_component_id_key" ON "salary_structure_lines"("structure_id", "component_id");

-- CreateIndex
CREATE INDEX "employee_salaries_company_id_employee_id_effective_from_idx" ON "employee_salaries"("company_id", "employee_id", "effective_from");

-- CreateIndex
CREATE INDEX "statutory_rules_company_id_code_effective_from_idx" ON "statutory_rules"("company_id", "code", "effective_from");

-- CreateIndex
CREATE INDEX "payroll_runs_company_id_year_month_idx" ON "payroll_runs"("company_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_company_id_run_no_key" ON "payroll_runs"("company_id", "run_no");

-- CreateIndex
CREATE INDEX "payroll_items_company_id_employee_id_idx" ON "payroll_items"("company_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_items_company_id_payslip_no_key" ON "payroll_items"("company_id", "payslip_no");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_items_run_id_employee_id_key" ON "payroll_items"("run_id", "employee_id");

-- AddForeignKey
ALTER TABLE "salary_structure_lines" ADD CONSTRAINT "salary_structure_lines_structure_id_fkey" FOREIGN KEY ("structure_id") REFERENCES "salary_structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_lines" ADD CONSTRAINT "salary_structure_lines_component_id_fkey" FOREIGN KEY ("component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salaries" ADD CONSTRAINT "employee_salaries_structure_id_fkey" FOREIGN KEY ("structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================
ALTER TABLE salary_components ADD CONSTRAINT salary_components_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE salary_structures ADD CONSTRAINT salary_structures_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE salary_structure_lines ADD CONSTRAINT salary_structure_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE employee_salaries ADD CONSTRAINT employee_salaries_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE employee_salaries ADD CONSTRAINT employee_salaries_employee_fkey FOREIGN KEY (employee_id) REFERENCES employees(id);
ALTER TABLE statutory_rules ADD CONSTRAINT statutory_rules_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE payroll_items ADD CONSTRAINT payroll_items_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE payroll_items ADD CONSTRAINT payroll_items_employee_fkey FOREIGN KEY (employee_id) REFERENCES employees(id);

ALTER TABLE salary_components ADD CONSTRAINT salary_components_kind_valid CHECK (kind IN ('earning', 'deduction', 'employer_contribution'));
ALTER TABLE salary_components ADD CONSTRAINT salary_components_calc_valid CHECK (calc_type IN ('fixed', 'percent_of_basic'));
ALTER TABLE salary_components ADD CONSTRAINT salary_components_val_nonneg CHECK (default_value >= 0);
ALTER TABLE salary_structure_lines ADD CONSTRAINT salary_structure_lines_amt_nonneg CHECK (amount >= 0);

ALTER TABLE employee_salaries ADD CONSTRAINT employee_salaries_basic_pos CHECK (basic_salary >= 0);
ALTER TABLE employee_salaries ADD CONSTRAINT employee_salaries_dates_valid CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE statutory_rules ADD CONSTRAINT statutory_rules_type_valid CHECK (rule_type IN ('percentage_employee', 'percentage_employer', 'progressive_tax'));
ALTER TABLE statutory_rules ADD CONSTRAINT statutory_rules_base_valid CHECK (base_type IN ('gross', 'basic', 'statutory_base', 'taxable'));
ALTER TABLE statutory_rules ADD CONSTRAINT statutory_rules_dates_valid CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_month_valid CHECK (month BETWEEN 1 AND 12);
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_status_valid CHECK (status IN ('draft', 'pending_approval', 'approved', 'paid', 'cancelled'));
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_posting_valid CHECK (posting_status IN ('none', 'pending', 'posted', 'failed'));

-- Row Level Security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'salary_components', 'salary_structures', 'salary_structure_lines', 'employee_salaries',
    'statutory_rules', 'payroll_runs', 'payroll_items'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- Freeze payroll_items once parent payroll_run is approved or paid
CREATE FUNCTION payroll_items_frozen_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r_status text;
BEGIN
  SELECT status INTO r_status FROM payroll_runs WHERE id = COALESCE(OLD.run_id, NEW.run_id);
  IF r_status IN ('approved', 'paid') THEN
    RAISE EXCEPTION 'payroll items are immutable once the payroll run is approved or paid' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER payroll_items_frozen_upd BEFORE UPDATE OR DELETE ON payroll_items
  FOR EACH ROW EXECUTE FUNCTION payroll_items_frozen_guard();
