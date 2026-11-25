-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_no" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "client_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'planning',
    "start_date" DATE,
    "end_date" DATE,
    "manager_id" UUID,
    "branch_id" UUID,
    "is_billable" BOOLEAN NOT NULL DEFAULT true,
    "budget_hours" DECIMAL(10,2),
    "completed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_members" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "cost_rate" DECIMAL(19,4),
    "allocation_pct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "joined_on" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "project_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_milestones" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "due_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "achieved_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "project_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_no" INTEGER NOT NULL,
    "milestone_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'todo',
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "assignee_id" UUID,
    "estimate_hours" DECIMAL(8,2),
    "start_date" DATE,
    "due_date" DATE,
    "completed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "project_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_task_dependencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "depends_on_task_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_task_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_task_comments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_task_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_budget_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "project_budget_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_cost_rates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "hourly_rate" DECIMAL(19,4) NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_cost_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheets" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "timesheet_no" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "total_hours" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "workflow_instance_id" UUID,
    "submitted_at" TIMESTAMPTZ,
    "decided_at" TIMESTAMPTZ,
    "reversed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "timesheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "timesheet_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID,
    "work_date" DATE NOT NULL,
    "hours" DECIMAL(5,2) NOT NULL,
    "is_billable" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "cost_rate" DECIMAL(19,4),
    "cost_amount" DECIMAL(19,4),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "time_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_expenses" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "expense_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "reference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'recorded',
    "voided_at" TIMESTAMPTZ,
    "void_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_cost_entries" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "employee_id" UUID,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "hours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "effective_date" DATE NOT NULL,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_cost_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "projects_company_id_status_idx" ON "projects"("company_id", "status");

-- CreateIndex
CREATE INDEX "projects_manager_id_idx" ON "projects"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_company_id_project_no_key" ON "projects"("company_id", "project_no");

-- CreateIndex
CREATE INDEX "project_members_employee_id_idx" ON "project_members"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_members_project_id_employee_id_key" ON "project_members"("project_id", "employee_id");

-- CreateIndex
CREATE INDEX "project_milestones_project_id_due_date_idx" ON "project_milestones"("project_id", "due_date");

-- CreateIndex
CREATE INDEX "project_tasks_project_id_status_idx" ON "project_tasks"("project_id", "status");

-- CreateIndex
CREATE INDEX "project_tasks_assignee_id_status_idx" ON "project_tasks"("assignee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_tasks_project_id_task_no_key" ON "project_tasks"("project_id", "task_no");

-- CreateIndex
CREATE INDEX "project_task_dependencies_depends_on_task_id_idx" ON "project_task_dependencies"("depends_on_task_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_task_dependencies_task_id_depends_on_task_id_key" ON "project_task_dependencies"("task_id", "depends_on_task_id");

-- CreateIndex
CREATE INDEX "project_task_comments_task_id_created_at_idx" ON "project_task_comments"("task_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_budget_lines_project_id_category_key" ON "project_budget_lines"("project_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_rates_employee_id_effective_from_key" ON "project_cost_rates"("employee_id", "effective_from");

-- CreateIndex
CREATE INDEX "timesheets_employee_id_status_idx" ON "timesheets"("employee_id", "status");

-- CreateIndex
CREATE INDEX "timesheets_company_id_period_start_idx" ON "timesheets"("company_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "timesheets_company_id_timesheet_no_key" ON "timesheets"("company_id", "timesheet_no");

-- CreateIndex
CREATE INDEX "time_entries_timesheet_id_idx" ON "time_entries"("timesheet_id");

-- CreateIndex
CREATE INDEX "time_entries_project_id_work_date_idx" ON "time_entries"("project_id", "work_date");

-- CreateIndex
CREATE INDEX "time_entries_employee_id_work_date_idx" ON "time_entries"("employee_id", "work_date");

-- CreateIndex
CREATE INDEX "project_expenses_project_id_expense_date_idx" ON "project_expenses"("project_id", "expense_date");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_entries_seq_key" ON "project_cost_entries"("seq");

-- CreateIndex
CREATE INDEX "project_cost_entries_project_id_category_idx" ON "project_cost_entries"("project_id", "category");

-- CreateIndex
CREATE INDEX "project_cost_entries_project_id_effective_date_idx" ON "project_cost_entries"("project_id", "effective_date");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "project_milestones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_dependencies" ADD CONSTRAINT "project_task_dependencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_dependencies" ADD CONSTRAINT "project_task_dependencies_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "project_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_dependencies" ADD CONSTRAINT "project_task_dependencies_depends_on_task_id_fkey" FOREIGN KEY ("depends_on_task_id") REFERENCES "project_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_comments" ADD CONSTRAINT "project_task_comments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_task_comments" ADD CONSTRAINT "project_task_comments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "project_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_budget_lines" ADD CONSTRAINT "project_budget_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_budget_lines" ADD CONSTRAINT "project_budget_lines_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_cost_rates" ADD CONSTRAINT "project_cost_rates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_cost_rates" ADD CONSTRAINT "project_cost_rates_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_timesheet_id_fkey" FOREIGN KEY ("timesheet_id") REFERENCES "timesheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "project_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_expenses" ADD CONSTRAINT "project_expenses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_expenses" ADD CONSTRAINT "project_expenses_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_cost_entries" ADD CONSTRAINT "project_cost_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_cost_entries" ADD CONSTRAINT "project_cost_entries_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_cost_entries" ADD CONSTRAINT "project_cost_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- ============================ integrity rules (hand-written) ============================

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE projects ADD CONSTRAINT projects_status_valid CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'cancelled'));
ALTER TABLE projects ADD CONSTRAINT projects_dates_valid CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date);
ALTER TABLE projects ADD CONSTRAINT projects_budget_hours_valid CHECK (budget_hours IS NULL OR budget_hours >= 0);

ALTER TABLE project_members ADD CONSTRAINT project_members_role_valid CHECK (role IN ('lead', 'member'));
ALTER TABLE project_members ADD CONSTRAINT project_members_allocation_valid CHECK (allocation_pct > 0 AND allocation_pct <= 100);
ALTER TABLE project_members ADD CONSTRAINT project_members_cost_rate_valid CHECK (cost_rate IS NULL OR cost_rate >= 0);

ALTER TABLE project_milestones ADD CONSTRAINT project_milestones_status_valid CHECK (status IN ('pending', 'achieved'));
ALTER TABLE project_milestones ADD CONSTRAINT project_milestones_achieved_valid CHECK ((status = 'achieved') = (achieved_at IS NOT NULL));

ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_status_valid CHECK (status IN ('todo', 'in_progress', 'blocked', 'in_review', 'done', 'cancelled'));
ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_priority_valid CHECK (priority IN ('low', 'medium', 'high', 'urgent'));
ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_estimate_valid CHECK (estimate_hours IS NULL OR estimate_hours >= 0);
ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_dates_valid CHECK (start_date IS NULL OR due_date IS NULL OR due_date >= start_date);
ALTER TABLE project_tasks ADD CONSTRAINT project_tasks_task_no_valid CHECK (task_no > 0);

ALTER TABLE project_task_dependencies ADD CONSTRAINT project_task_dependencies_not_self CHECK (task_id <> depends_on_task_id);

ALTER TABLE project_budget_lines ADD CONSTRAINT project_budget_lines_category_valid CHECK (category IN ('labour', 'materials', 'travel', 'subcontract', 'other'));
ALTER TABLE project_budget_lines ADD CONSTRAINT project_budget_lines_amount_valid CHECK (amount >= 0);

ALTER TABLE project_cost_rates ADD CONSTRAINT project_cost_rates_rate_valid CHECK (hourly_rate >= 0);

ALTER TABLE timesheets ADD CONSTRAINT timesheets_status_valid CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled'));
ALTER TABLE timesheets ADD CONSTRAINT timesheets_period_valid CHECK (period_end >= period_start AND period_end - period_start <= 30);
ALTER TABLE timesheets ADD CONSTRAINT timesheets_total_valid CHECK (total_hours >= 0);
-- One live timesheet per employee and day: the database refuses overlapping periods (race-proof, unlike an app check).
ALTER TABLE timesheets ADD CONSTRAINT timesheets_no_overlap
  EXCLUDE USING gist (employee_id WITH =, daterange(period_start, period_end, '[]') WITH &&)
  WHERE (status IN ('draft', 'submitted', 'approved', 'rejected'));

ALTER TABLE time_entries ADD CONSTRAINT time_entries_hours_valid CHECK (hours > 0 AND hours <= 24);
ALTER TABLE time_entries ADD CONSTRAINT time_entries_cost_valid CHECK ((cost_rate IS NULL) = (cost_amount IS NULL) AND (cost_amount IS NULL OR cost_amount >= 0));
CREATE UNIQUE INDEX time_entries_project_day_key ON time_entries (timesheet_id, project_id, work_date) WHERE task_id IS NULL;
CREATE UNIQUE INDEX time_entries_task_day_key ON time_entries (timesheet_id, project_id, task_id, work_date) WHERE task_id IS NOT NULL;

ALTER TABLE project_expenses ADD CONSTRAINT project_expenses_category_valid CHECK (category IN ('materials', 'travel', 'subcontract', 'other'));
ALTER TABLE project_expenses ADD CONSTRAINT project_expenses_amount_valid CHECK (amount > 0);
ALTER TABLE project_expenses ADD CONSTRAINT project_expenses_status_valid CHECK (status IN ('recorded', 'voided'));

ALTER TABLE project_cost_entries ADD CONSTRAINT project_cost_entries_category_valid CHECK (category IN ('labour', 'materials', 'travel', 'subcontract', 'other'));
ALTER TABLE project_cost_entries ADD CONSTRAINT project_cost_entries_kind_valid CHECK (kind IN ('posting', 'reversal'));
ALTER TABLE project_cost_entries ADD CONSTRAINT project_cost_entries_source_valid CHECK (source_type IN ('time_entry', 'expense'));
ALTER TABLE project_cost_entries ADD CONSTRAINT project_cost_entries_sign_valid CHECK (
  (kind = 'posting' AND amount >= 0 AND hours >= 0) OR (kind = 'reversal' AND amount <= 0 AND hours <= 0));
-- A source is posted at most once and reversed at most once.
CREATE UNIQUE INDEX project_cost_entries_source_once ON project_cost_entries (source_type, source_id, kind);

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'projects', 'project_members', 'project_milestones', 'project_tasks', 'project_task_dependencies', 'project_task_comments',
    'project_budget_lines', 'project_cost_rates', 'timesheets', 'time_entries', 'project_expenses', 'project_cost_entries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- The cost ledger is append-only: actuals are derived, corrections are reversal rows ----
REVOKE UPDATE, DELETE, TRUNCATE ON project_cost_entries FROM erp_app;
CREATE FUNCTION project_cost_entries_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'project_cost_entries is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER project_cost_entries_no_update BEFORE UPDATE ON project_cost_entries
  FOR EACH ROW EXECUTE FUNCTION project_cost_entries_immutable();

-- ---- Time entries of an approved (or reversed) timesheet are frozen: they are the evidence behind posted costs ----
CREATE FUNCTION time_entries_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ts_id uuid; frozen boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN ts_id := NEW.timesheet_id; ELSE ts_id := OLD.timesheet_id; END IF;
  SELECT (status = 'approved' OR reversed_at IS NOT NULL) INTO frozen FROM timesheets WHERE id = ts_id;
  IF COALESCE(frozen, false) THEN
    RAISE EXCEPTION 'time entries of an approved timesheet cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER time_entries_frozen_guard BEFORE INSERT OR UPDATE OR DELETE ON time_entries
  FOR EACH ROW EXECUTE FUNCTION time_entries_frozen();
