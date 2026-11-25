-- CreateTable
CREATE TABLE "performance_rating_levels" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "value" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_rating_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_kpis" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_cycles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "self_due_date" DATE,
    "manager_due_date" DATE,
    "goals_share" DECIMAL(5,2) NOT NULL DEFAULT 70,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "opened_at" TIMESTAMPTZ,
    "closed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_cycle_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "weight" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "performance_cycle_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_appraisals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "appraisal_no" TEXT NOT NULL,
    "cycle_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "self_score" DECIMAL(6,2),
    "manager_score" DECIMAL(6,2),
    "calibrated_score" DECIMAL(6,2),
    "calibration_note" TEXT,
    "final_score" DECIMAL(6,2),
    "final_rating_value" INTEGER,
    "final_rating_label" TEXT,
    "self_comment" TEXT,
    "manager_comment" TEXT,
    "final_summary" TEXT,
    "ack_comment" TEXT,
    "self_submitted_at" TIMESTAMPTZ,
    "manager_submitted_at" TIMESTAMPTZ,
    "manager_submitted_by" UUID,
    "calibrated_at" TIMESTAMPTZ,
    "calibrated_by" UUID,
    "finalized_at" TIMESTAMPTZ,
    "finalized_by" UUID,
    "acknowledged_at" TIMESTAMPTZ,
    "self_reminded_at" TIMESTAMPTZ,
    "manager_reminded_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_appraisals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_appraisal_ratings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "appraisal_id" UUID NOT NULL,
    "rater_role" TEXT NOT NULL,
    "goal_id" UUID,
    "competency_id" UUID,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "weight" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_appraisal_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_appraisal_history" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "appraisal_id" UUID NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_appraisal_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_goals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "weight" DECIMAL(5,2) NOT NULL,
    "target_value" DECIMAL(19,4),
    "due_date" DATE NOT NULL,
    "progress_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "kpi_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_feedback" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "subject_employee_id" UUID NOT NULL,
    "reviewer_employee_id" UUID NOT NULL,
    "requested_by_user_id" UUID NOT NULL,
    "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "due_date" DATE,
    "rating" INTEGER,
    "strengths" TEXT,
    "improvements" TEXT,
    "responded_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "performance_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_records" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "record_no" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "course" TEXT NOT NULL,
    "provider" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "hours" DECIMAL(7,2),
    "notes" TEXT,
    "source" TEXT NOT NULL DEFAULT 'hr',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "training_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "performance_rating_levels_company_id_value_key" ON "performance_rating_levels"("company_id", "value");

-- CreateIndex
CREATE UNIQUE INDEX "performance_competencies_company_id_code_key" ON "performance_competencies"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "performance_kpis_company_id_code_key" ON "performance_kpis"("company_id", "code");

-- CreateIndex
CREATE INDEX "performance_cycles_company_id_status_idx" ON "performance_cycles"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "performance_cycles_company_id_name_key" ON "performance_cycles"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "performance_cycle_competencies_cycle_id_competency_id_key" ON "performance_cycle_competencies"("cycle_id", "competency_id");

-- CreateIndex
CREATE INDEX "performance_appraisals_employee_id_idx" ON "performance_appraisals"("employee_id");

-- CreateIndex
CREATE INDEX "performance_appraisals_company_id_status_idx" ON "performance_appraisals"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "performance_appraisals_cycle_id_employee_id_key" ON "performance_appraisals"("cycle_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "performance_appraisals_company_id_appraisal_no_key" ON "performance_appraisals"("company_id", "appraisal_no");

-- CreateIndex
CREATE INDEX "performance_appraisal_ratings_appraisal_id_rater_role_idx" ON "performance_appraisal_ratings"("appraisal_id", "rater_role");

-- CreateIndex
CREATE UNIQUE INDEX "performance_appraisal_history_seq_key" ON "performance_appraisal_history"("seq");

-- CreateIndex
CREATE INDEX "performance_appraisal_history_appraisal_id_seq_idx" ON "performance_appraisal_history"("appraisal_id", "seq");

-- CreateIndex
CREATE INDEX "performance_goals_cycle_id_employee_id_idx" ON "performance_goals"("cycle_id", "employee_id");

-- CreateIndex
CREATE INDEX "performance_goals_company_id_status_idx" ON "performance_goals"("company_id", "status");

-- CreateIndex
CREATE INDEX "performance_feedback_reviewer_employee_id_status_idx" ON "performance_feedback"("reviewer_employee_id", "status");

-- CreateIndex
CREATE INDEX "performance_feedback_subject_employee_id_idx" ON "performance_feedback"("subject_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "performance_feedback_cycle_id_subject_employee_id_reviewer__key" ON "performance_feedback"("cycle_id", "subject_employee_id", "reviewer_employee_id");

-- CreateIndex
CREATE INDEX "training_records_employee_id_status_idx" ON "training_records"("employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "training_records_company_id_record_no_key" ON "training_records"("company_id", "record_no");

-- AddForeignKey
ALTER TABLE "performance_rating_levels" ADD CONSTRAINT "performance_rating_levels_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_competencies" ADD CONSTRAINT "performance_competencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_kpis" ADD CONSTRAINT "performance_kpis_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_cycles" ADD CONSTRAINT "performance_cycles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_cycle_competencies" ADD CONSTRAINT "performance_cycle_competencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_cycle_competencies" ADD CONSTRAINT "performance_cycle_competencies_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "performance_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_cycle_competencies" ADD CONSTRAINT "performance_cycle_competencies_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "performance_competencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisals" ADD CONSTRAINT "performance_appraisals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisals" ADD CONSTRAINT "performance_appraisals_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "performance_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisals" ADD CONSTRAINT "performance_appraisals_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisal_ratings" ADD CONSTRAINT "performance_appraisal_ratings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisal_ratings" ADD CONSTRAINT "performance_appraisal_ratings_appraisal_id_fkey" FOREIGN KEY ("appraisal_id") REFERENCES "performance_appraisals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisal_ratings" ADD CONSTRAINT "performance_appraisal_ratings_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "performance_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisal_ratings" ADD CONSTRAINT "performance_appraisal_ratings_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "performance_competencies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisal_history" ADD CONSTRAINT "performance_appraisal_history_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_appraisal_history" ADD CONSTRAINT "performance_appraisal_history_appraisal_id_fkey" FOREIGN KEY ("appraisal_id") REFERENCES "performance_appraisals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goals" ADD CONSTRAINT "performance_goals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goals" ADD CONSTRAINT "performance_goals_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "performance_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goals" ADD CONSTRAINT "performance_goals_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goals" ADD CONSTRAINT "performance_goals_kpi_id_fkey" FOREIGN KEY ("kpi_id") REFERENCES "performance_kpis"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_feedback" ADD CONSTRAINT "performance_feedback_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_feedback" ADD CONSTRAINT "performance_feedback_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "performance_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_feedback" ADD CONSTRAINT "performance_feedback_subject_employee_id_fkey" FOREIGN KEY ("subject_employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_feedback" ADD CONSTRAINT "performance_feedback_reviewer_employee_id_fkey" FOREIGN KEY ("reviewer_employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ============================ integrity rules (hand-written) ============================

ALTER TABLE performance_rating_levels ADD CONSTRAINT performance_rating_levels_value_valid CHECK (value BETWEEN 1 AND 10);

ALTER TABLE performance_kpis ADD CONSTRAINT performance_kpis_target_type_valid CHECK (target_type IN ('higher_better', 'lower_better', 'target'));

ALTER TABLE performance_cycles ADD CONSTRAINT performance_cycles_status_valid CHECK (status IN ('draft', 'open', 'closed'));
ALTER TABLE performance_cycles ADD CONSTRAINT performance_cycles_period_valid CHECK (period_end >= period_start);
ALTER TABLE performance_cycles ADD CONSTRAINT performance_cycles_share_valid CHECK (goals_share >= 0 AND goals_share <= 100);
ALTER TABLE performance_cycles ADD CONSTRAINT performance_cycles_due_valid
  CHECK (self_due_date IS NULL OR manager_due_date IS NULL OR manager_due_date >= self_due_date);

ALTER TABLE performance_cycle_competencies ADD CONSTRAINT performance_cycle_competencies_weight_valid CHECK (weight > 0 AND weight <= 100);

ALTER TABLE performance_appraisals ADD CONSTRAINT performance_appraisals_status_valid
  CHECK (status IN ('draft', 'self_submitted', 'manager_submitted', 'calibrated', 'finalized', 'acknowledged'));
-- A finalised appraisal always carries its final score and rating; an earlier one never does.
ALTER TABLE performance_appraisals ADD CONSTRAINT performance_appraisals_final_consistent
  CHECK ((status IN ('finalized', 'acknowledged')) = (final_score IS NOT NULL AND final_rating_value IS NOT NULL AND finalized_at IS NOT NULL));
ALTER TABLE performance_appraisals ADD CONSTRAINT performance_appraisals_flow_consistent
  CHECK (
    (status = 'draft' AND self_submitted_at IS NULL AND manager_submitted_at IS NULL)
    OR (status <> 'draft' AND self_submitted_at IS NOT NULL)
  );
ALTER TABLE performance_appraisals ADD CONSTRAINT performance_appraisals_calibrated_consistent
  CHECK ((status IN ('calibrated', 'finalized', 'acknowledged')) = (calibrated_score IS NOT NULL));
ALTER TABLE performance_appraisals ADD CONSTRAINT performance_appraisals_acknowledged_consistent
  CHECK ((status = 'acknowledged') = (acknowledged_at IS NOT NULL));

ALTER TABLE performance_appraisal_ratings ADD CONSTRAINT performance_appraisal_ratings_role_valid CHECK (rater_role IN ('self', 'manager'));
ALTER TABLE performance_appraisal_ratings ADD CONSTRAINT performance_appraisal_ratings_rating_valid CHECK (rating BETWEEN 1 AND 10);
ALTER TABLE performance_appraisal_ratings ADD CONSTRAINT performance_appraisal_ratings_weight_valid CHECK (weight >= 0 AND weight <= 100);
-- An item is exactly one of a goal or a competency.
ALTER TABLE performance_appraisal_ratings ADD CONSTRAINT performance_appraisal_ratings_item_valid
  CHECK ((goal_id IS NOT NULL) <> (competency_id IS NOT NULL));
CREATE UNIQUE INDEX performance_appraisal_ratings_goal_key ON performance_appraisal_ratings (appraisal_id, rater_role, goal_id) WHERE goal_id IS NOT NULL;
CREATE UNIQUE INDEX performance_appraisal_ratings_competency_key ON performance_appraisal_ratings (appraisal_id, rater_role, competency_id) WHERE competency_id IS NOT NULL;

ALTER TABLE performance_appraisal_history ADD CONSTRAINT performance_appraisal_history_status_valid
  CHECK (to_status IN ('draft', 'self_submitted', 'manager_submitted', 'calibrated', 'finalized', 'acknowledged'));

ALTER TABLE performance_goals ADD CONSTRAINT performance_goals_weight_valid CHECK (weight > 0 AND weight <= 100);
ALTER TABLE performance_goals ADD CONSTRAINT performance_goals_progress_valid CHECK (progress_percent >= 0 AND progress_percent <= 100);
ALTER TABLE performance_goals ADD CONSTRAINT performance_goals_status_valid CHECK (status IN ('not_started', 'in_progress', 'achieved', 'missed', 'cancelled'));

ALTER TABLE performance_feedback ADD CONSTRAINT performance_feedback_status_valid CHECK (status IN ('requested', 'submitted', 'declined'));
ALTER TABLE performance_feedback ADD CONSTRAINT performance_feedback_not_self CHECK (subject_employee_id <> reviewer_employee_id);
ALTER TABLE performance_feedback ADD CONSTRAINT performance_feedback_rating_valid CHECK (rating IS NULL OR rating BETWEEN 1 AND 10);
ALTER TABLE performance_feedback ADD CONSTRAINT performance_feedback_response_consistent
  CHECK (status <> 'submitted' OR (responded_at IS NOT NULL AND (rating IS NOT NULL OR strengths IS NOT NULL OR improvements IS NOT NULL)));

ALTER TABLE training_records ADD CONSTRAINT training_records_status_valid CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled'));
ALTER TABLE training_records ADD CONSTRAINT training_records_source_valid CHECK (source IN ('hr', 'self'));
ALTER TABLE training_records ADD CONSTRAINT training_records_dates_valid CHECK (end_date IS NULL OR end_date >= start_date);
ALTER TABLE training_records ADD CONSTRAINT training_records_hours_valid CHECK (hours IS NULL OR hours >= 0);
ALTER TABLE training_records ADD CONSTRAINT training_records_completed_has_end CHECK (status <> 'completed' OR end_date IS NOT NULL);

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'performance_rating_levels', 'performance_competencies', 'performance_kpis', 'performance_cycles', 'performance_cycle_competencies',
    'performance_appraisals', 'performance_appraisal_ratings', 'performance_appraisal_history', 'performance_goals', 'performance_feedback',
    'training_records'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- The appraisal history is append-only: a transition is never edited or removed ----
REVOKE UPDATE, DELETE, TRUNCATE ON performance_appraisal_history FROM erp_app;
CREATE FUNCTION performance_appraisal_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'performance_appraisal_history is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER performance_appraisal_history_no_update BEFORE UPDATE ON performance_appraisal_history
  FOR EACH ROW EXECUTE FUNCTION performance_appraisal_history_immutable();

-- ---- Once finalised, an appraisal's outcome cannot change (only the acknowledgement may follow) ----
CREATE FUNCTION performance_appraisal_final_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('finalized', 'acknowledged') AND (
       NEW.final_score IS DISTINCT FROM OLD.final_score OR NEW.final_rating_value IS DISTINCT FROM OLD.final_rating_value
       OR NEW.calibrated_score IS DISTINCT FROM OLD.calibrated_score OR NEW.manager_score IS DISTINCT FROM OLD.manager_score
       OR NEW.self_score IS DISTINCT FROM OLD.self_score OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.cycle_id IS DISTINCT FROM OLD.cycle_id) THEN
    RAISE EXCEPTION 'a finalised appraisal cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER performance_appraisal_final_guard BEFORE UPDATE ON performance_appraisals
  FOR EACH ROW EXECUTE FUNCTION performance_appraisal_final_guard();
