-- CreateTable
CREATE TABLE "crm_lead_sources" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_lead_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_scoring_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "value" TEXT,
    "points" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_scoring_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_customer_categories" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_customer_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_leads" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "lead_no" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "company_name" TEXT,
    "job_title" TEXT,
    "email" TEXT,
    "email_norm" TEXT,
    "phone" TEXT,
    "phone_key" TEXT,
    "name_key" TEXT NOT NULL,
    "source_id" UUID,
    "campaign_id" UUID,
    "industry" TEXT,
    "city" TEXT,
    "country" CHAR(2),
    "estimated_value" DECIMAL(19,4),
    "status" TEXT NOT NULL DEFAULT 'new',
    "status_reason" TEXT,
    "score" INTEGER NOT NULL DEFAULT 0,
    "score_detail" JSONB,
    "owner_id" UUID,
    "branch_id" UUID,
    "notes" TEXT,
    "converted_customer_id" UUID,
    "converted_opportunity_id" UUID,
    "converted_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_lead_history" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "change_type" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_lead_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_customers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "customer_code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legal_name" TEXT,
    "category_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'active',
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "registration_no" TEXT,
    "tax_id" TEXT,
    "credit_limit" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "payment_terms_days" INTEGER NOT NULL DEFAULT 0,
    "currency" CHAR(3),
    "owner_id" UUID,
    "branch_id" UUID,
    "notes" TEXT,
    "source_lead_id" UUID,
    "archived_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_customer_addresses" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "postal_code" TEXT,
    "country" CHAR(2) NOT NULL DEFAULT 'LK',
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_customer_contacts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "job_title" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_customer_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_pipelines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_pipelines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_pipeline_stages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "probability" DECIMAL(9,6) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_pipeline_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_opportunities" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "customer_id" UUID,
    "lead_id" UUID,
    "value" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3),
    "expected_close_date" DATE,
    "probability" DECIMAL(9,6) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "owner_id" UUID,
    "branch_id" UUID,
    "close_reason" TEXT,
    "closed_at" TIMESTAMPTZ,
    "stage_entered_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_opportunity_history" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "change_type" TEXT NOT NULL,
    "from_stage_id" UUID,
    "to_stage_id" UUID,
    "note" TEXT,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_opportunity_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_activities" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT,
    "lead_id" UUID,
    "customer_id" UUID,
    "opportunity_id" UUID,
    "ticket_id" UUID,
    "owner_id" UUID,
    "occurred_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" TIMESTAMPTZ,
    "reminder_at" TIMESTAMPTZ,
    "reminder_sent_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_campaigns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "budget" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "actual_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "start_date" DATE,
    "end_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "description" TEXT,
    "owner_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_campaign_members" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "lead_id" UUID,
    "customer_id" UUID,
    "responded_at" TIMESTAMPTZ,
    "note" TEXT,
    "added_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_campaign_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_tickets" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "ticket_no" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "is_complaint" BOOLEAN NOT NULL DEFAULT false,
    "assignee_id" UUID,
    "branch_id" UUID,
    "sla_due_at" TIMESTAMPTZ NOT NULL,
    "resolution" TEXT,
    "resolved_at" TIMESTAMPTZ,
    "closed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "crm_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_ticket_comments" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author_id" UUID,
    "body" TEXT NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_ticket_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_ticket_history" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "change_type" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_ticket_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crm_lead_sources_company_id_code_key" ON "crm_lead_sources"("company_id", "code");

-- CreateIndex
CREATE INDEX "crm_scoring_rules_company_id_is_active_idx" ON "crm_scoring_rules"("company_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "crm_customer_categories_company_id_code_key" ON "crm_customer_categories"("company_id", "code");

-- CreateIndex
CREATE INDEX "crm_leads_company_id_status_idx" ON "crm_leads"("company_id", "status");

-- CreateIndex
CREATE INDEX "crm_leads_company_id_email_norm_idx" ON "crm_leads"("company_id", "email_norm");

-- CreateIndex
CREATE INDEX "crm_leads_company_id_phone_key_idx" ON "crm_leads"("company_id", "phone_key");

-- CreateIndex
CREATE INDEX "crm_leads_company_id_name_key_idx" ON "crm_leads"("company_id", "name_key");

-- CreateIndex
CREATE INDEX "crm_leads_owner_id_idx" ON "crm_leads"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_leads_company_id_lead_no_key" ON "crm_leads"("company_id", "lead_no");

-- CreateIndex
CREATE UNIQUE INDEX "crm_lead_history_seq_key" ON "crm_lead_history"("seq");

-- CreateIndex
CREATE INDEX "crm_lead_history_lead_id_seq_idx" ON "crm_lead_history"("lead_id", "seq");

-- CreateIndex
CREATE INDEX "crm_customers_company_id_status_idx" ON "crm_customers"("company_id", "status");

-- CreateIndex
CREATE INDEX "crm_customers_company_id_name_idx" ON "crm_customers"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "crm_customers_company_id_customer_code_key" ON "crm_customers"("company_id", "customer_code");

-- CreateIndex
CREATE UNIQUE INDEX "crm_customer_addresses_customer_id_type_key" ON "crm_customer_addresses"("customer_id", "type");

-- CreateIndex
CREATE INDEX "crm_customer_contacts_customer_id_idx" ON "crm_customer_contacts"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_pipelines_company_id_name_key" ON "crm_pipelines"("company_id", "name");

-- CreateIndex
CREATE INDEX "crm_pipeline_stages_pipeline_id_position_idx" ON "crm_pipeline_stages"("pipeline_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "crm_pipeline_stages_pipeline_id_name_key" ON "crm_pipeline_stages"("pipeline_id", "name");

-- CreateIndex
CREATE INDEX "crm_opportunities_company_id_status_idx" ON "crm_opportunities"("company_id", "status");

-- CreateIndex
CREATE INDEX "crm_opportunities_pipeline_id_stage_id_idx" ON "crm_opportunities"("pipeline_id", "stage_id");

-- CreateIndex
CREATE INDEX "crm_opportunities_owner_id_idx" ON "crm_opportunities"("owner_id");

-- CreateIndex
CREATE INDEX "crm_opportunities_customer_id_idx" ON "crm_opportunities"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_opportunity_history_seq_key" ON "crm_opportunity_history"("seq");

-- CreateIndex
CREATE INDEX "crm_opportunity_history_opportunity_id_seq_idx" ON "crm_opportunity_history"("opportunity_id", "seq");

-- CreateIndex
CREATE INDEX "crm_activities_company_id_owner_id_completed_at_idx" ON "crm_activities"("company_id", "owner_id", "completed_at");

-- CreateIndex
CREATE INDEX "crm_activities_lead_id_idx" ON "crm_activities"("lead_id");

-- CreateIndex
CREATE INDEX "crm_activities_customer_id_idx" ON "crm_activities"("customer_id");

-- CreateIndex
CREATE INDEX "crm_activities_opportunity_id_idx" ON "crm_activities"("opportunity_id");

-- CreateIndex
CREATE INDEX "crm_activities_ticket_id_idx" ON "crm_activities"("ticket_id");

-- CreateIndex
CREATE INDEX "crm_activities_reminder_at_idx" ON "crm_activities"("reminder_at");

-- CreateIndex
CREATE INDEX "crm_campaigns_company_id_status_idx" ON "crm_campaigns"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "crm_campaigns_company_id_name_key" ON "crm_campaigns"("company_id", "name");

-- CreateIndex
CREATE INDEX "crm_campaign_members_campaign_id_idx" ON "crm_campaign_members"("campaign_id");

-- CreateIndex
CREATE INDEX "crm_tickets_company_id_status_idx" ON "crm_tickets"("company_id", "status");

-- CreateIndex
CREATE INDEX "crm_tickets_assignee_id_idx" ON "crm_tickets"("assignee_id");

-- CreateIndex
CREATE INDEX "crm_tickets_customer_id_idx" ON "crm_tickets"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_tickets_company_id_ticket_no_key" ON "crm_tickets"("company_id", "ticket_no");

-- CreateIndex
CREATE UNIQUE INDEX "crm_ticket_comments_seq_key" ON "crm_ticket_comments"("seq");

-- CreateIndex
CREATE INDEX "crm_ticket_comments_ticket_id_seq_idx" ON "crm_ticket_comments"("ticket_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "crm_ticket_history_seq_key" ON "crm_ticket_history"("seq");

-- CreateIndex
CREATE INDEX "crm_ticket_history_ticket_id_seq_idx" ON "crm_ticket_history"("ticket_id", "seq");

-- AddForeignKey
ALTER TABLE "crm_lead_sources" ADD CONSTRAINT "crm_lead_sources_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_scoring_rules" ADD CONSTRAINT "crm_scoring_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_customer_categories" ADD CONSTRAINT "crm_customer_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "crm_lead_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "crm_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_converted_customer_id_fkey" FOREIGN KEY ("converted_customer_id") REFERENCES "crm_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_converted_opportunity_id_fkey" FOREIGN KEY ("converted_opportunity_id") REFERENCES "crm_opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_lead_history" ADD CONSTRAINT "crm_lead_history_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_customers" ADD CONSTRAINT "crm_customers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_customers" ADD CONSTRAINT "crm_customers_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "crm_customer_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_customers" ADD CONSTRAINT "crm_customers_source_lead_id_fkey" FOREIGN KEY ("source_lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_customer_addresses" ADD CONSTRAINT "crm_customer_addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_customer_contacts" ADD CONSTRAINT "crm_customer_contacts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_pipelines" ADD CONSTRAINT "crm_pipelines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_pipeline_stages" ADD CONSTRAINT "crm_pipeline_stages_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "crm_pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "crm_pipelines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "crm_pipeline_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_opportunity_history" ADD CONSTRAINT "crm_opportunity_history_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "crm_opportunities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "crm_opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "crm_tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_campaign_members" ADD CONSTRAINT "crm_campaign_members_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "crm_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_campaign_members" ADD CONSTRAINT "crm_campaign_members_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_campaign_members" ADD CONSTRAINT "crm_campaign_members_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_tickets" ADD CONSTRAINT "crm_tickets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_tickets" ADD CONSTRAINT "crm_tickets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_ticket_comments" ADD CONSTRAINT "crm_ticket_comments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "crm_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_ticket_history" ADD CONSTRAINT "crm_ticket_history_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "crm_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ============================ integrity rules (hand-written) ============================

ALTER TABLE crm_lead_sources ADD CONSTRAINT crm_lead_sources_code_valid CHECK (code ~ '^[A-Za-z0-9_-]{1,30}$');
ALTER TABLE crm_customer_categories ADD CONSTRAINT crm_customer_categories_code_valid CHECK (code ~ '^[A-Za-z0-9_-]{1,30}$');

ALTER TABLE crm_scoring_rules ADD CONSTRAINT crm_scoring_rules_field_valid
  CHECK (field IN ('source', 'industry', 'jobTitle', 'companyName', 'email', 'phone', 'city', 'country', 'estimatedValue', 'status'));
ALTER TABLE crm_scoring_rules ADD CONSTRAINT crm_scoring_rules_operator_valid
  CHECK (operator IN ('eq', 'neq', 'contains', 'in', 'gt', 'gte', 'lt', 'lte', 'is_set', 'is_empty'));
ALTER TABLE crm_scoring_rules ADD CONSTRAINT crm_scoring_rules_points_valid CHECK (points BETWEEN -1000 AND 1000);
ALTER TABLE crm_scoring_rules ADD CONSTRAINT crm_scoring_rules_value_needed
  CHECK (operator IN ('is_set', 'is_empty') OR value IS NOT NULL);

ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_status_valid CHECK (status IN ('new', 'contacted', 'qualified', 'unqualified', 'converted'));
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_value_valid CHECK (estimated_value IS NULL OR estimated_value >= 0);
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_converted_consistent
  CHECK ((status = 'converted') = (converted_customer_id IS NOT NULL AND converted_at IS NOT NULL));

ALTER TABLE crm_customers ADD CONSTRAINT crm_customers_type_valid CHECK (type IN ('individual', 'business'));
ALTER TABLE crm_customers ADD CONSTRAINT crm_customers_status_valid CHECK (status IN ('active', 'inactive', 'blocked', 'archived'));
ALTER TABLE crm_customers ADD CONSTRAINT crm_customers_credit_valid CHECK (credit_limit >= 0);
ALTER TABLE crm_customers ADD CONSTRAINT crm_customers_terms_valid CHECK (payment_terms_days BETWEEN 0 AND 3650);
ALTER TABLE crm_customers ADD CONSTRAINT crm_customers_archive_consistent CHECK ((status = 'archived') = (archived_at IS NOT NULL));
-- one business registration number per company (case is ignored)
CREATE UNIQUE INDEX crm_customers_registration_no_key ON crm_customers (company_id, lower(registration_no)) WHERE registration_no IS NOT NULL;

ALTER TABLE crm_customer_addresses ADD CONSTRAINT crm_customer_addresses_type_valid CHECK (type IN ('billing', 'shipping'));
-- at most one primary contact per customer, enforced by the database (the service guarantees there is exactly one)
CREATE UNIQUE INDEX crm_customer_contacts_one_primary ON crm_customer_contacts (customer_id) WHERE is_primary;

CREATE UNIQUE INDEX crm_pipelines_one_default ON crm_pipelines (company_id) WHERE is_default;
ALTER TABLE crm_pipeline_stages ADD CONSTRAINT crm_pipeline_stages_probability_valid CHECK (probability >= 0 AND probability <= 100);
ALTER TABLE crm_pipeline_stages ADD CONSTRAINT crm_pipeline_stages_position_valid CHECK (position >= 1);

ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_status_valid CHECK (status IN ('open', 'won', 'lost'));
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_value_valid CHECK (value >= 0);
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_probability_valid CHECK (probability >= 0 AND probability <= 100);
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_party_present CHECK (customer_id IS NOT NULL OR lead_id IS NOT NULL);
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_closed_consistent CHECK ((status = 'open') = (closed_at IS NULL));
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_lost_reason CHECK (status <> 'lost' OR close_reason IS NOT NULL);
ALTER TABLE crm_opportunity_history ADD CONSTRAINT crm_opportunity_history_type_valid CHECK (change_type IN ('created', 'stage_moved', 'won', 'lost'));

ALTER TABLE crm_activities ADD CONSTRAINT crm_activities_type_valid CHECK (type IN ('call', 'email', 'meeting', 'note', 'task'));
ALTER TABLE crm_activities ADD CONSTRAINT crm_activities_due_only_tasks CHECK (type = 'task' OR (due_at IS NULL AND reminder_at IS NULL));

ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_channel_valid CHECK (channel IN ('email', 'sms', 'social', 'event', 'print', 'web', 'other'));
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_status_valid CHECK (status IN ('draft', 'active', 'completed', 'cancelled'));
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_money_valid CHECK (budget >= 0 AND actual_cost >= 0);
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_dates_valid CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date);
ALTER TABLE crm_campaign_members ADD CONSTRAINT crm_campaign_members_one_party
  CHECK ((lead_id IS NOT NULL AND customer_id IS NULL) OR (lead_id IS NULL AND customer_id IS NOT NULL));
CREATE UNIQUE INDEX crm_campaign_members_lead_key ON crm_campaign_members (campaign_id, lead_id) WHERE lead_id IS NOT NULL;
CREATE UNIQUE INDEX crm_campaign_members_customer_key ON crm_campaign_members (campaign_id, customer_id) WHERE customer_id IS NOT NULL;

ALTER TABLE crm_tickets ADD CONSTRAINT crm_tickets_priority_valid CHECK (priority IN ('low', 'medium', 'high', 'urgent'));
ALTER TABLE crm_tickets ADD CONSTRAINT crm_tickets_status_valid CHECK (status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed'));
ALTER TABLE crm_tickets ADD CONSTRAINT crm_tickets_resolution_present CHECK (status NOT IN ('resolved', 'closed') OR (resolution IS NOT NULL AND resolved_at IS NOT NULL));
ALTER TABLE crm_ticket_comments ADD CONSTRAINT crm_ticket_comments_body_present CHECK (length(btrim(body)) > 0);

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'crm_lead_sources', 'crm_scoring_rules', 'crm_customer_categories', 'crm_leads', 'crm_lead_history', 'crm_customers',
    'crm_customer_addresses', 'crm_customer_contacts', 'crm_pipelines', 'crm_pipeline_stages', 'crm_opportunities',
    'crm_opportunity_history', 'crm_activities', 'crm_campaigns', 'crm_campaign_members', 'crm_tickets',
    'crm_ticket_comments', 'crm_ticket_history'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- History tables and ticket comments are append-only: corrections are new rows ----
CREATE FUNCTION crm_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_lead_history', 'crm_opportunity_history', 'crm_ticket_comments', 'crm_ticket_history'] LOOP
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON %I FROM erp_app', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION crm_append_only()', t || '_no_update', t);
  END LOOP;
END $$;
