-- CreateTable
CREATE TABLE "leave_types" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_paid" BOOLEAN NOT NULL DEFAULT true,
    "annual_days" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "accrual_method" TEXT NOT NULL DEFAULT 'upfront',
    "carry_forward_max" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "allow_half_day" BOOLEAN NOT NULL DEFAULT true,
    "max_consecutive_days" INTEGER,
    "requires_approval" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "leave_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'public',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "request_no" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "half_day" TEXT,
    "days" DECIMAL(6,2) NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "workflow_instance_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "cancelled_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_ledger" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "entry_type" TEXT NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "leave_request_id" UUID,
    "period" TEXT,
    "effective_date" DATE NOT NULL,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_types_company_id_code_key" ON "leave_types"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_company_id_date_key" ON "holidays"("company_id", "date");

-- CreateIndex
CREATE INDEX "leave_requests_employee_id_status_idx" ON "leave_requests"("employee_id", "status");

-- CreateIndex
CREATE INDEX "leave_requests_company_id_start_date_idx" ON "leave_requests"("company_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "leave_requests_company_id_request_no_key" ON "leave_requests"("company_id", "request_no");

-- CreateIndex
CREATE UNIQUE INDEX "leave_ledger_seq_key" ON "leave_ledger"("seq");

-- CreateIndex
CREATE INDEX "leave_ledger_employee_id_leave_type_id_year_idx" ON "leave_ledger"("employee_id", "leave_type_id", "year");

-- AddForeignKey
ALTER TABLE "leave_types" ADD CONSTRAINT "leave_types_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger" ADD CONSTRAINT "leave_ledger_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger" ADD CONSTRAINT "leave_ledger_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger" ADD CONSTRAINT "leave_ledger_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger" ADD CONSTRAINT "leave_ledger_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================

-- Needed for the "no overlapping leave" exclusion constraint (equality on employee + range overlap).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE leave_types ADD CONSTRAINT leave_types_accrual_valid CHECK (accrual_method IN ('upfront', 'monthly'));
ALTER TABLE leave_types ADD CONSTRAINT leave_types_days_valid CHECK (annual_days >= 0 AND annual_days <= 366 AND carry_forward_max >= 0);
ALTER TABLE leave_types ADD CONSTRAINT leave_types_max_consecutive_valid CHECK (max_consecutive_days IS NULL OR max_consecutive_days >= 1);

ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_valid CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_dates_valid CHECK (end_date >= start_date);
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_days_positive CHECK (days > 0);
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_half_day_valid
  CHECK (half_day IS NULL OR (half_day IN ('morning', 'afternoon') AND start_date = end_date AND days = 0.5));
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_single_year CHECK (EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM end_date));

-- The database itself refuses overlapping pending/approved leave for one employee (race-proof, unlike an app check).
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_no_overlap
  EXCLUDE USING gist (employee_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
  WHERE (status IN ('pending', 'approved'));

ALTER TABLE holidays ADD CONSTRAINT holidays_kind_valid CHECK (kind IN ('public', 'company'));
ALTER TABLE leave_ledger ADD CONSTRAINT leave_ledger_entry_valid
  CHECK (entry_type IN ('accrual', 'carry_forward', 'adjustment', 'usage', 'reversal', 'expiry'));
ALTER TABLE leave_ledger ADD CONSTRAINT leave_ledger_days_nonzero CHECK (days <> 0);
CREATE UNIQUE INDEX leave_ledger_period_key ON leave_ledger (employee_id, leave_type_id, entry_type, period) WHERE period IS NOT NULL;
-- A request is deducted at most once and reversed at most once.
CREATE UNIQUE INDEX leave_ledger_usage_once ON leave_ledger (leave_request_id, entry_type) WHERE entry_type IN ('usage', 'reversal');

-- The workflow engine gains a "manager" approver (the requester's line manager).
ALTER TABLE workflow_steps DROP CONSTRAINT workflow_steps_approver_type_valid;
ALTER TABLE workflow_steps ADD CONSTRAINT workflow_steps_approver_type_valid CHECK (approver_type IN ('user', 'role', 'manager'));

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leave_types', 'holidays', 'leave_requests', 'leave_ledger'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- The leave ledger is append-only: balances are derived, corrections are new entries ----
REVOKE UPDATE, DELETE, TRUNCATE ON leave_ledger FROM erp_app;
CREATE FUNCTION leave_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'leave_ledger is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER leave_ledger_no_update BEFORE UPDATE ON leave_ledger
  FOR EACH ROW EXECUTE FUNCTION leave_ledger_immutable();
