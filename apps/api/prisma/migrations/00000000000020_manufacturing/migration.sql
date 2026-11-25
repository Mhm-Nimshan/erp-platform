-- CreateTable
CREATE TABLE "boms" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "finished_variant_id" UUID NOT NULL,
    "output_qty" DECIMAL(19,4) NOT NULL DEFAULT 1,
    "margin_type" TEXT NOT NULL DEFAULT 'percent',
    "margin_value" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "boms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "bom_id" UUID NOT NULL,
    "component_variant_id" UUID NOT NULL,
    "qty_required" DECIMAL(19,4) NOT NULL,
    "scrap_percent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "notes" TEXT,

    CONSTRAINT "bom_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_cost_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "bom_id" UUID NOT NULL,
    "cost_type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "basis" TEXT NOT NULL DEFAULT 'per_unit',

    CONSTRAINT "bom_cost_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "work_order_no" TEXT NOT NULL,
    "bom_id" UUID NOT NULL,
    "finished_variant_id" UUID NOT NULL,
    "source_warehouse_id" UUID NOT NULL,
    "destination_warehouse_id" UUID NOT NULL,
    "planned_qty" DECIMAL(19,4) NOT NULL,
    "produced_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "scrap_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "materials_issued" BOOLEAN NOT NULL DEFAULT false,
    "margin_type" TEXT NOT NULL DEFAULT 'percent',
    "margin_value" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "material_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "additional_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_manufacturing_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unit_manufacturing_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unit_margin" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unit_selling_price" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "planned_start_date" DATE,
    "planned_end_date" DATE,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "batch_no" TEXT,
    "expiry_date" DATE,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_materials" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "work_order_id" UUID NOT NULL,
    "component_variant_id" UUID NOT NULL,
    "planned_qty" DECIMAL(19,4) NOT NULL,
    "issued_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "actual_unit_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,

    CONSTRAINT "work_order_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_costs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "work_order_id" UUID NOT NULL,
    "cost_type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "basis" TEXT NOT NULL DEFAULT 'per_unit',
    "computed_total" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_order_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manufacturing_transfers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "transfer_no" TEXT NOT NULL,
    "work_order_id" UUID NOT NULL,
    "finished_variant_id" UUID NOT NULL,
    "from_warehouse_id" UUID NOT NULL,
    "from_branch_id" UUID,
    "to_warehouse_id" UUID NOT NULL,
    "to_branch_id" UUID,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_manufacturing_cost" DECIMAL(19,4) NOT NULL,
    "include_margin" BOOLEAN NOT NULL DEFAULT false,
    "margin_type" TEXT NOT NULL DEFAULT 'percent',
    "margin_value" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unit_margin" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unit_transfer_price" DECIMAL(19,4) NOT NULL,
    "total_cost" DECIMAL(19,4) NOT NULL,
    "total_margin" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_transfer_value" DECIMAL(19,4) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "dispatched_at" TIMESTAMPTZ,
    "received_at" TIMESTAMPTZ,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "manufacturing_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "boms_company_id_finished_variant_id_idx" ON "boms"("company_id", "finished_variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "boms_company_id_code_key" ON "boms"("company_id", "code");

-- CreateIndex
CREATE INDEX "bom_lines_bom_id_idx" ON "bom_lines"("bom_id");

-- CreateIndex
CREATE UNIQUE INDEX "bom_lines_bom_id_component_variant_id_key" ON "bom_lines"("bom_id", "component_variant_id");

-- CreateIndex
CREATE INDEX "bom_cost_items_bom_id_idx" ON "bom_cost_items"("bom_id");

-- CreateIndex
CREATE INDEX "work_orders_company_id_status_idx" ON "work_orders"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_company_id_work_order_no_key" ON "work_orders"("company_id", "work_order_no");

-- CreateIndex
CREATE INDEX "work_order_materials_work_order_id_idx" ON "work_order_materials"("work_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "work_order_materials_work_order_id_component_variant_id_key" ON "work_order_materials"("work_order_id", "component_variant_id");

-- CreateIndex
CREATE INDEX "work_order_costs_work_order_id_idx" ON "work_order_costs"("work_order_id");

-- CreateIndex
CREATE INDEX "manufacturing_transfers_company_id_status_idx" ON "manufacturing_transfers"("company_id", "status");

-- CreateIndex
CREATE INDEX "manufacturing_transfers_work_order_id_idx" ON "manufacturing_transfers"("work_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "manufacturing_transfers_company_id_transfer_no_key" ON "manufacturing_transfers"("company_id", "transfer_no");

-- AddForeignKey
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "boms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_cost_items" ADD CONSTRAINT "bom_cost_items_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "boms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "boms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_materials" ADD CONSTRAINT "work_order_materials_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_costs" ADD CONSTRAINT "work_order_costs_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manufacturing_transfers" ADD CONSTRAINT "manufacturing_transfers_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================
ALTER TABLE boms ADD CONSTRAINT boms_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE boms ADD CONSTRAINT boms_finished_variant_fkey FOREIGN KEY (finished_variant_id) REFERENCES product_variants(id);
ALTER TABLE bom_lines ADD CONSTRAINT bom_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE bom_lines ADD CONSTRAINT bom_lines_component_variant_fkey FOREIGN KEY (component_variant_id) REFERENCES product_variants(id);
ALTER TABLE bom_cost_items ADD CONSTRAINT bom_cost_items_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_finished_variant_fkey FOREIGN KEY (finished_variant_id) REFERENCES product_variants(id);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_source_wh_fkey FOREIGN KEY (source_warehouse_id) REFERENCES warehouses(id);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_dest_wh_fkey FOREIGN KEY (destination_warehouse_id) REFERENCES warehouses(id);
ALTER TABLE work_order_materials ADD CONSTRAINT work_order_materials_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE work_order_materials ADD CONSTRAINT work_order_materials_variant_fkey FOREIGN KEY (component_variant_id) REFERENCES product_variants(id);
ALTER TABLE work_order_costs ADD CONSTRAINT work_order_costs_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_variant_fkey FOREIGN KEY (finished_variant_id) REFERENCES product_variants(id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_from_wh_fkey FOREIGN KEY (from_warehouse_id) REFERENCES warehouses(id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_to_wh_fkey FOREIGN KEY (to_warehouse_id) REFERENCES warehouses(id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_from_br_fkey FOREIGN KEY (from_branch_id) REFERENCES branches(id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_to_br_fkey FOREIGN KEY (to_branch_id) REFERENCES branches(id);

ALTER TABLE boms ADD CONSTRAINT boms_output_qty_pos CHECK (output_qty > 0);
ALTER TABLE boms ADD CONSTRAINT boms_margin_type_valid CHECK (margin_type IN ('percent', 'fixed'));
ALTER TABLE boms ADD CONSTRAINT boms_margin_nonneg CHECK (margin_value >= 0);

ALTER TABLE bom_lines ADD CONSTRAINT bom_lines_qty_pos CHECK (qty_required > 0);
ALTER TABLE bom_lines ADD CONSTRAINT bom_lines_scrap_valid CHECK (scrap_percent >= 0 AND scrap_percent < 100);

ALTER TABLE bom_cost_items ADD CONSTRAINT bom_cost_items_type_valid CHECK (cost_type IN ('labour', 'overhead', 'packaging', 'utility', 'machine', 'other'));
ALTER TABLE bom_cost_items ADD CONSTRAINT bom_cost_items_basis_valid CHECK (basis IN ('per_unit', 'per_batch'));
ALTER TABLE bom_cost_items ADD CONSTRAINT bom_cost_items_amt_nonneg CHECK (amount >= 0);

ALTER TABLE work_orders ADD CONSTRAINT work_orders_qty_valid CHECK (planned_qty > 0 AND produced_qty >= 0 AND scrap_qty >= 0);
ALTER TABLE work_orders ADD CONSTRAINT work_orders_status_valid CHECK (status IN ('draft', 'released', 'in_progress', 'completed', 'cancelled'));
ALTER TABLE work_orders ADD CONSTRAINT work_orders_margin_type_valid CHECK (margin_type IN ('percent', 'fixed'));
ALTER TABLE work_orders ADD CONSTRAINT work_orders_margin_nonneg CHECK (margin_value >= 0);

ALTER TABLE work_order_materials ADD CONSTRAINT work_order_materials_qty_valid CHECK (planned_qty > 0 AND issued_qty >= 0);
ALTER TABLE work_order_costs ADD CONSTRAINT work_order_costs_type_valid CHECK (cost_type IN ('labour', 'overhead', 'packaging', 'utility', 'machine', 'other'));
ALTER TABLE work_order_costs ADD CONSTRAINT work_order_costs_basis_valid CHECK (basis IN ('per_unit', 'per_batch'));
ALTER TABLE work_order_costs ADD CONSTRAINT work_order_costs_amt_nonneg CHECK (amount >= 0);

ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_distinct_wh CHECK (from_warehouse_id <> to_warehouse_id);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_qty_pos CHECK (qty > 0);
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_status_valid CHECK (status IN ('draft', 'in_transit', 'received', 'cancelled'));
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_margin_type_valid CHECK (margin_type IN ('percent', 'fixed'));
ALTER TABLE manufacturing_transfers ADD CONSTRAINT manufacturing_transfers_margin_nonneg CHECK (margin_value >= 0);

-- Row Level Security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'boms', 'bom_lines', 'bom_cost_items',
    'work_orders', 'work_order_materials', 'work_order_costs', 'manufacturing_transfers'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;
