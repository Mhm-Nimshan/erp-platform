-- CreateTable
CREATE TABLE "recruitment_stages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'in_progress',
    "position" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "recruitment_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vacancies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "vacancy_no" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department_id" UUID NOT NULL,
    "designation_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "hiring_manager_id" UUID,
    "headcount" INTEGER NOT NULL,
    "filled_count" INTEGER NOT NULL DEFAULT 0,
    "employment_type" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "workflow_instance_id" UUID,
    "opened_at" TIMESTAMPTZ,
    "closed_at" TIMESTAMPTZ,
    "close_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "vacancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" TEXT,
    "email_norm" TEXT,
    "phone" TEXT,
    "phone_norm" TEXT,
    "source" TEXT NOT NULL,
    "source_detail" TEXT,
    "current_employer" TEXT,
    "notes" TEXT,
    "consent_given" BOOLEAN NOT NULL DEFAULT false,
    "consent_at" TIMESTAMPTZ,
    "retention_until" DATE,
    "status" TEXT NOT NULL DEFAULT 'active',
    "anonymised_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recruitment_applications" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "vacancy_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "rejection_reason" TEXT,
    "notes" TEXT,
    "applied_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ,
    "hired_employee_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "recruitment_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_stage_history" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "from_stage_id" UUID,
    "to_stage_id" UUID NOT NULL,
    "from_code" TEXT,
    "to_code" TEXT NOT NULL,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_stage_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interviews" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "location" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_panel_members" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,

    CONSTRAINT "interview_panel_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_feedback" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "interviewer_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "recommendation" TEXT NOT NULL,
    "comments" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "submitted_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "interview_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_offers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "offered_salary" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "start_date" DATE NOT NULL,
    "expiry_date" DATE NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "workflow_instance_id" UUID,
    "sent_at" TIMESTAMPTZ,
    "responded_at" TIMESTAMPTZ,
    "decline_reason" TEXT,
    "hired_employee_id" UUID,
    "hired_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "job_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recruitment_stages_company_id_code_key" ON "recruitment_stages"("company_id", "code");

-- CreateIndex
CREATE INDEX "vacancies_company_id_status_idx" ON "vacancies"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "vacancies_company_id_vacancy_no_key" ON "vacancies"("company_id", "vacancy_no");

-- CreateIndex
CREATE INDEX "candidates_company_id_status_idx" ON "candidates"("company_id", "status");

-- CreateIndex
CREATE INDEX "recruitment_applications_vacancy_id_status_idx" ON "recruitment_applications"("vacancy_id", "status");

-- CreateIndex
CREATE INDEX "recruitment_applications_company_id_stage_id_idx" ON "recruitment_applications"("company_id", "stage_id");

-- CreateIndex
CREATE UNIQUE INDEX "recruitment_applications_candidate_id_vacancy_id_key" ON "recruitment_applications"("candidate_id", "vacancy_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_stage_history_seq_key" ON "application_stage_history"("seq");

-- CreateIndex
CREATE INDEX "application_stage_history_application_id_seq_idx" ON "application_stage_history"("application_id", "seq");

-- CreateIndex
CREATE INDEX "application_stage_history_company_id_to_code_idx" ON "application_stage_history"("company_id", "to_code");

-- CreateIndex
CREATE INDEX "interviews_application_id_idx" ON "interviews"("application_id");

-- CreateIndex
CREATE INDEX "interviews_company_id_scheduled_at_idx" ON "interviews"("company_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "interview_panel_members_employee_id_idx" ON "interview_panel_members"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_panel_members_interview_id_employee_id_key" ON "interview_panel_members"("interview_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_feedback_interview_id_interviewer_id_key" ON "interview_feedback"("interview_id", "interviewer_id");

-- CreateIndex
CREATE INDEX "job_offers_application_id_idx" ON "job_offers"("application_id");

-- CreateIndex
CREATE INDEX "job_offers_company_id_status_idx" ON "job_offers"("company_id", "status");

-- AddForeignKey
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_vacancy_id_fkey" FOREIGN KEY ("vacancy_id") REFERENCES "vacancies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "recruitment_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_stage_history" ADD CONSTRAINT "application_stage_history_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "recruitment_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "recruitment_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_panel_members" ADD CONSTRAINT "interview_panel_members_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_offers" ADD CONSTRAINT "job_offers_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "recruitment_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ============================ integrity rules (hand-written) ============================

-- ---- Foreign keys to shared tables (declared here only; the Prisma models carry plain uuid columns) ----
ALTER TABLE recruitment_stages ADD CONSTRAINT recruitment_stages_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE vacancies ADD CONSTRAINT vacancies_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE vacancies ADD CONSTRAINT vacancies_department_fkey FOREIGN KEY (department_id) REFERENCES departments(id);
ALTER TABLE vacancies ADD CONSTRAINT vacancies_designation_fkey FOREIGN KEY (designation_id) REFERENCES designations(id);
ALTER TABLE vacancies ADD CONSTRAINT vacancies_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE vacancies ADD CONSTRAINT vacancies_hiring_manager_fkey FOREIGN KEY (hiring_manager_id) REFERENCES employees(id);
ALTER TABLE candidates ADD CONSTRAINT candidates_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE recruitment_applications ADD CONSTRAINT recruitment_applications_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE recruitment_applications ADD CONSTRAINT recruitment_applications_hired_employee_fkey FOREIGN KEY (hired_employee_id) REFERENCES employees(id);
ALTER TABLE application_stage_history ADD CONSTRAINT application_stage_history_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE interviews ADD CONSTRAINT interviews_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE interview_panel_members ADD CONSTRAINT interview_panel_members_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE interview_panel_members ADD CONSTRAINT interview_panel_members_employee_fkey FOREIGN KEY (employee_id) REFERENCES employees(id);
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_interviewer_fkey FOREIGN KEY (interviewer_id) REFERENCES employees(id);
ALTER TABLE job_offers ADD CONSTRAINT job_offers_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE job_offers ADD CONSTRAINT job_offers_hired_employee_fkey FOREIGN KEY (hired_employee_id) REFERENCES employees(id);

-- ---- Pipeline stages ----
ALTER TABLE recruitment_stages ADD CONSTRAINT recruitment_stages_kind_valid CHECK (kind IN ('initial', 'in_progress', 'hired', 'rejected'));
ALTER TABLE recruitment_stages ADD CONSTRAINT recruitment_stages_code_valid CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE recruitment_stages ADD CONSTRAINT recruitment_stages_position_valid CHECK (position >= 0);
-- One active entry, hired and rejected stage per company: applications always have an unambiguous start and outcome.
CREATE UNIQUE INDEX recruitment_stages_one_special_kind ON recruitment_stages (company_id, kind) WHERE kind IN ('initial', 'hired', 'rejected') AND is_active;

-- ---- Vacancies ----
ALTER TABLE vacancies ADD CONSTRAINT vacancies_status_valid CHECK (status IN ('draft', 'pending_approval', 'open', 'on_hold', 'closed', 'filled'));
ALTER TABLE vacancies ADD CONSTRAINT vacancies_employment_type_valid CHECK (employment_type IN ('permanent', 'contract', 'probation', 'intern', 'part_time'));
ALTER TABLE vacancies ADD CONSTRAINT vacancies_headcount_valid CHECK (headcount >= 1 AND headcount <= 1000);
-- Backstop for the hire race: more hires than headcount can never be stored.
ALTER TABLE vacancies ADD CONSTRAINT vacancies_filled_valid CHECK (filled_count >= 0 AND filled_count <= headcount);

-- ---- Candidates (duplicates are refused by the database as well as by the service) ----
ALTER TABLE candidates ADD CONSTRAINT candidates_status_valid CHECK (status IN ('active', 'anonymised'));
ALTER TABLE candidates ADD CONSTRAINT candidates_source_valid CHECK (source IN ('referral', 'job_board', 'company_website', 'agency', 'walk_in', 'social_media', 'campus', 'other'));
ALTER TABLE candidates ADD CONSTRAINT candidates_email_norm_valid CHECK (email_norm IS NULL OR email_norm = lower(btrim(email_norm)));
-- An anonymised candidate holds no personal contact data.
ALTER TABLE candidates ADD CONSTRAINT candidates_anonymised_clean
  CHECK (status = 'active' OR (email IS NULL AND email_norm IS NULL AND phone IS NULL AND phone_norm IS NULL AND anonymised_at IS NOT NULL));
CREATE UNIQUE INDEX candidates_email_key ON candidates (company_id, email_norm) WHERE email_norm IS NOT NULL;
CREATE UNIQUE INDEX candidates_phone_key ON candidates (company_id, phone_norm) WHERE phone_norm IS NOT NULL;

-- ---- Applications ----
ALTER TABLE recruitment_applications ADD CONSTRAINT recruitment_applications_status_valid CHECK (status IN ('active', 'rejected', 'hired'));
ALTER TABLE recruitment_applications ADD CONSTRAINT recruitment_applications_hired_valid
  CHECK ((status = 'hired') = (hired_employee_id IS NOT NULL));
CREATE UNIQUE INDEX recruitment_applications_hired_employee_key ON recruitment_applications (hired_employee_id) WHERE hired_employee_id IS NOT NULL;

-- ---- Interviews and feedback ----
ALTER TABLE interviews ADD CONSTRAINT interviews_status_valid CHECK (status IN ('scheduled', 'completed', 'cancelled'));
ALTER TABLE interviews ADD CONSTRAINT interviews_mode_valid CHECK (mode IN ('in_person', 'phone', 'video'));
ALTER TABLE interviews ADD CONSTRAINT interviews_duration_valid CHECK (duration_minutes >= 5 AND duration_minutes <= 720);
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_rating_valid CHECK (rating >= 1 AND rating <= 5);
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_recommendation_valid CHECK (recommendation IN ('strong_yes', 'yes', 'no', 'strong_no'));
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_status_valid CHECK (status IN ('draft', 'submitted'));
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_submitted_valid CHECK ((status = 'submitted') = (submitted_at IS NOT NULL));

-- ---- Job offers ----
ALTER TABLE job_offers ADD CONSTRAINT job_offers_status_valid
  CHECK (status IN ('draft', 'pending_approval', 'approved', 'sent', 'accepted', 'declined', 'expired', 'cancelled'));
ALTER TABLE job_offers ADD CONSTRAINT job_offers_salary_valid CHECK (offered_salary > 0);
ALTER TABLE job_offers ADD CONSTRAINT job_offers_dates_valid CHECK (expiry_date <= start_date);
ALTER TABLE job_offers ADD CONSTRAINT job_offers_hired_valid CHECK (hired_employee_id IS NULL OR status = 'accepted');
-- At most one live offer per application; a declined/expired/cancelled offer frees the slot.
CREATE UNIQUE INDEX job_offers_one_live_per_application ON job_offers (application_id) WHERE status IN ('draft', 'pending_approval', 'approved', 'sent', 'accepted');
CREATE UNIQUE INDEX job_offers_hired_employee_key ON job_offers (hired_employee_id) WHERE hired_employee_id IS NOT NULL;

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['recruitment_stages', 'vacancies', 'candidates', 'recruitment_applications', 'application_stage_history',
                           'interviews', 'interview_panel_members', 'interview_feedback', 'job_offers'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- Stage history is append-only: a candidate's journey is never rewritten ----
REVOKE UPDATE, DELETE, TRUNCATE ON application_stage_history FROM erp_app;
CREATE FUNCTION application_stage_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'application_stage_history is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER application_stage_history_no_update BEFORE UPDATE ON application_stage_history
  FOR EACH ROW EXECUTE FUNCTION application_stage_history_immutable();

-- ---- Submitted feedback is final: only the comment may be erased (candidate anonymisation) ----
CREATE FUNCTION interview_feedback_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'submitted' AND (
       NEW.status <> 'submitted' OR NEW.rating <> OLD.rating OR NEW.recommendation <> OLD.recommendation
       OR NEW.interviewer_id <> OLD.interviewer_id OR NEW.interview_id <> OLD.interview_id
       OR (NEW.comments IS NOT NULL AND NEW.comments IS DISTINCT FROM OLD.comments)) THEN
    RAISE EXCEPTION 'submitted interview feedback is final' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER interview_feedback_final_guard BEFORE UPDATE ON interview_feedback
  FOR EACH ROW EXECUTE FUNCTION interview_feedback_final();
