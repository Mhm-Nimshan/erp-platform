-- CreateTable
CREATE TABLE "scheduled_reports" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "report_type" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'csv',
    "cadence" TEXT NOT NULL DEFAULT 'weekly',
    "filters" JSONB NOT NULL DEFAULT '{}',
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_run_at" TIMESTAMPTZ,
    "next_run_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "scheduled_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_executions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "scheduled_report_id" UUID,
    "report_type" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'completed',
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "executed_by" UUID,
    "executed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "scheduled_reports_company_id_is_active_idx" ON "scheduled_reports"("company_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_reports_company_id_name_key" ON "scheduled_reports"("company_id", "name");

-- CreateIndex
CREATE INDEX "report_executions_company_id_executed_at_idx" ON "report_executions"("company_id", "executed_at");

-- AddForeignKey
ALTER TABLE "report_executions" ADD CONSTRAINT "report_executions_scheduled_report_id_fkey" FOREIGN KEY ("scheduled_report_id") REFERENCES "scheduled_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================
ALTER TABLE scheduled_reports ADD CONSTRAINT scheduled_reports_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE report_executions ADD CONSTRAINT report_executions_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);

ALTER TABLE scheduled_reports ADD CONSTRAINT scheduled_reports_format_valid CHECK (format IN ('csv', 'json'));
ALTER TABLE scheduled_reports ADD CONSTRAINT scheduled_reports_cadence_valid CHECK (cadence IN ('daily', 'weekly', 'monthly'));
ALTER TABLE report_executions ADD CONSTRAINT report_executions_status_valid CHECK (status IN ('running', 'completed', 'failed'));

-- Row Level Security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['scheduled_reports', 'report_executions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;
