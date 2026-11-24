-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "late_grace_minutes" INTEGER NOT NULL DEFAULT 0,
    "early_grace_minutes" INTEGER NOT NULL DEFAULT 0,
    "overtime_after_minutes" INTEGER,
    "min_overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "half_day_below_minutes" INTEGER,
    "working_days" INTEGER[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_assignments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "shift_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_punches" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "punched_at" TIMESTAMPTZ NOT NULL,
    "work_date" DATE NOT NULL,
    "direction" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "device_id" TEXT NOT NULL DEFAULT '',
    "reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_punches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "first_in" TIMESTAMPTZ,
    "last_out" TIMESTAMPTZ,
    "worked_minutes" INTEGER NOT NULL DEFAULT 0,
    "late_minutes" INTEGER NOT NULL DEFAULT 0,
    "early_leave_minutes" INTEGER NOT NULL DEFAULT 0,
    "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "shift_id" UUID,
    "leave_request_id" UUID,
    "leave_half_day" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_corrections" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "correction_no" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "proposed_in" TIMESTAMPTZ,
    "proposed_out" TIMESTAMPTZ,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "workflow_instance_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shifts_company_id_name_key" ON "shifts"("company_id", "name");

-- CreateIndex
CREATE INDEX "shift_assignments_employee_id_valid_from_idx" ON "shift_assignments"("employee_id", "valid_from");

-- CreateIndex
CREATE INDEX "shift_assignments_shift_id_idx" ON "shift_assignments"("shift_id");

-- CreateIndex
CREATE INDEX "attendance_punches_employee_id_work_date_idx" ON "attendance_punches"("employee_id", "work_date");

-- CreateIndex
CREATE INDEX "attendance_punches_company_id_work_date_idx" ON "attendance_punches"("company_id", "work_date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_punches_employee_id_punched_at_direction_device__key" ON "attendance_punches"("employee_id", "punched_at", "direction", "device_id");

-- CreateIndex
CREATE INDEX "attendance_records_company_id_date_idx" ON "attendance_records"("company_id", "date");

-- CreateIndex
CREATE INDEX "attendance_records_leave_request_id_idx" ON "attendance_records"("leave_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_employee_id_date_key" ON "attendance_records"("employee_id", "date");

-- CreateIndex
CREATE INDEX "attendance_corrections_employee_id_date_idx" ON "attendance_corrections"("employee_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_corrections_company_id_correction_no_key" ON "attendance_corrections"("company_id", "correction_no");

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ============================ integrity rules (hand-written) ============================

-- Needed for the "no overlapping shift assignment" exclusion constraint (also created by migration 8; harmless if present).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE shifts ADD CONSTRAINT shifts_times_valid
  CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND end_time > start_time);
ALTER TABLE shifts ADD CONSTRAINT shifts_minutes_valid
  CHECK (break_minutes >= 0 AND break_minutes <= 720 AND late_grace_minutes >= 0 AND early_grace_minutes >= 0
         AND min_overtime_minutes >= 0 AND (overtime_after_minutes IS NULL OR overtime_after_minutes >= 0)
         AND (half_day_below_minutes IS NULL OR half_day_below_minutes >= 0));
ALTER TABLE shifts ADD CONSTRAINT shifts_working_days_valid
  CHECK (cardinality(working_days) BETWEEN 1 AND 7 AND working_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]);

ALTER TABLE shift_assignments ADD CONSTRAINT shift_assignments_dates_valid CHECK (valid_to IS NULL OR valid_to >= valid_from);
-- The database refuses overlapping assignment periods for one employee (race-proof; an open end means "until further notice").
ALTER TABLE shift_assignments ADD CONSTRAINT shift_assignments_no_overlap
  EXCLUDE USING gist (employee_id WITH =, daterange(valid_from, valid_to, '[]') WITH &&);

ALTER TABLE attendance_punches ADD CONSTRAINT attendance_punches_direction_valid CHECK (direction IN ('in', 'out'));
ALTER TABLE attendance_punches ADD CONSTRAINT attendance_punches_source_valid CHECK (source IN ('web', 'manual', 'biometric'));
-- A manual entry always carries the reason it was made.
ALTER TABLE attendance_punches ADD CONSTRAINT attendance_punches_manual_reason
  CHECK (source <> 'manual' OR (reason IS NOT NULL AND length(btrim(reason)) >= 3));

ALTER TABLE attendance_records ADD CONSTRAINT attendance_records_status_valid
  CHECK (status IN ('present', 'absent', 'late', 'half_day', 'on_leave', 'holiday', 'weekend'));
ALTER TABLE attendance_records ADD CONSTRAINT attendance_records_source_valid CHECK (source IN ('punches', 'correction', 'leave', 'system'));
ALTER TABLE attendance_records ADD CONSTRAINT attendance_records_minutes_valid
  CHECK (worked_minutes >= 0 AND late_minutes >= 0 AND early_leave_minutes >= 0 AND overtime_minutes >= 0);
ALTER TABLE attendance_records ADD CONSTRAINT attendance_records_times_valid CHECK (first_in IS NULL OR last_out IS NULL OR last_out >= first_in);

ALTER TABLE attendance_corrections ADD CONSTRAINT attendance_corrections_status_valid
  CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE attendance_corrections ADD CONSTRAINT attendance_corrections_proposal_valid
  CHECK ((proposed_in IS NOT NULL OR proposed_out IS NOT NULL) AND (proposed_in IS NULL OR proposed_out IS NULL OR proposed_out > proposed_in));
-- One open correction per employee and day.
CREATE UNIQUE INDEX attendance_corrections_one_pending ON attendance_corrections (employee_id, date) WHERE status = 'pending';

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shifts', 'shift_assignments', 'attendance_punches', 'attendance_records', 'attendance_corrections'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- Raw punches are append-only: a correction never edits what a device or person recorded ----
REVOKE UPDATE, DELETE, TRUNCATE ON attendance_punches FROM erp_app;
CREATE FUNCTION attendance_punches_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'attendance_punches is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER attendance_punches_no_update BEFORE UPDATE ON attendance_punches
  FOR EACH ROW EXECUTE FUNCTION attendance_punches_immutable();
