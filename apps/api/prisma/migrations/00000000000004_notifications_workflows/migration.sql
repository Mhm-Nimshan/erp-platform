-- CreateTable
CREATE TABLE "notification_templates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "email_subject" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "in_app" BOOLEAN NOT NULL DEFAULT true,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'email',
    "to_address" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_definitions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_steps" (
    "id" UUID NOT NULL,
    "definition_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "approver_type" TEXT NOT NULL,
    "approver_id" UUID NOT NULL,
    "condition" JSONB,
    "sla_hours" INTEGER,
    "escalate_to_user_id" UUID,
    "allow_self_approval" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "workflow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_instances" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "definition_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "requester_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "current_step_order" INTEGER,
    "round" INTEGER NOT NULL DEFAULT 1,
    "context" JSONB,
    "submitted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "workflow_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_tasks" (
    "id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "source" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_actions" (
    "id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "step_order" INTEGER,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_delegations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "from_user_id" UUID NOT NULL,
    "to_user_id" UUID NOT NULL,
    "valid_from" TIMESTAMPTZ NOT NULL,
    "valid_to" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_company_id_type_key" ON "notification_templates"("company_id", "type");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "notifications_company_id_idx" ON "notifications"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_user_id_company_id_type_channel_key" ON "notification_preferences"("user_id", "company_id", "type", "channel");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_next_attempt_at_idx" ON "notification_deliveries"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "workflow_definitions_company_id_entity_type_idx" ON "workflow_definitions"("company_id", "entity_type");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definitions_company_id_entity_type_version_key" ON "workflow_definitions"("company_id", "entity_type", "version");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_steps_definition_id_step_order_key" ON "workflow_steps"("definition_id", "step_order");

-- CreateIndex
CREATE INDEX "workflow_instances_company_id_entity_type_entity_id_idx" ON "workflow_instances"("company_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "workflow_instances_company_id_status_idx" ON "workflow_instances"("company_id", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_user_id_status_idx" ON "workflow_tasks"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_tasks_instance_id_step_order_round_user_id_key" ON "workflow_tasks"("instance_id", "step_order", "round", "user_id");

-- CreateIndex
CREATE INDEX "workflow_actions_instance_id_created_at_idx" ON "workflow_actions"("instance_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_delegations_company_id_from_user_id_idx" ON "workflow_delegations"("company_id", "from_user_id");

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_definitions" ADD CONSTRAINT "workflow_definitions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_steps" ADD CONSTRAINT "workflow_steps_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "workflow_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_instances" ADD CONSTRAINT "workflow_instances_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_instances" ADD CONSTRAINT "workflow_instances_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "workflow_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_actions" ADD CONSTRAINT "workflow_actions_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================

-- Status / enum-like CHECKs
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_channel_valid CHECK (channel IN ('in_app', 'email'));
ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_status_valid CHECK (status IN ('pending', 'sent', 'failed'));
ALTER TABLE workflow_steps ADD CONSTRAINT workflow_steps_approver_type_valid CHECK (approver_type IN ('user', 'role'));
ALTER TABLE workflow_steps ADD CONSTRAINT workflow_steps_order_positive CHECK (step_order >= 1);
ALTER TABLE workflow_steps ADD CONSTRAINT workflow_steps_sla_positive CHECK (sla_hours IS NULL OR sla_hours >= 1);
ALTER TABLE workflow_instances ADD CONSTRAINT workflow_instances_status_valid CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE workflow_tasks ADD CONSTRAINT workflow_tasks_status_valid CHECK (status IN ('pending', 'done', 'delegated', 'cancelled'));
ALTER TABLE workflow_tasks ADD CONSTRAINT workflow_tasks_source_valid CHECK (source IN ('approver', 'standing_delegate', 'delegate', 'escalation'));
ALTER TABLE workflow_delegations ADD CONSTRAINT workflow_delegations_window_valid CHECK (valid_to > valid_from);

-- At most one active definition per entity type, and one pending instance per business entity.
CREATE UNIQUE INDEX workflow_definitions_one_active ON workflow_definitions (company_id, entity_type) WHERE is_active;
CREATE UNIQUE INDEX workflow_instances_one_pending ON workflow_instances (company_id, entity_type, entity_id) WHERE status = 'pending';

-- ---- Row level security on every tenant table (fails closed when app.company_id is unset) ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'notification_templates', 'notifications', 'notification_preferences',
    'workflow_definitions', 'workflow_steps', 'workflow_instances', 'workflow_tasks', 'workflow_actions', 'workflow_delegations'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- Workflow history is append-only ----
REVOKE UPDATE, DELETE, TRUNCATE ON workflow_actions FROM erp_app;
CREATE FUNCTION workflow_actions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'workflow_actions is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER workflow_actions_no_update BEFORE UPDATE ON workflow_actions
  FOR EACH ROW EXECUTE FUNCTION workflow_actions_immutable();
-- DELETE is allowed only through the parent's ON DELETE CASCADE (instance removal in tests/admin); direct deletes by the app role are revoked above.
