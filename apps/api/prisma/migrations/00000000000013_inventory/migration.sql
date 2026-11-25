-- CreateTable
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "units" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_conversions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "from_unit_id" UUID NOT NULL,
    "to_unit_id" UUID NOT NULL,
    "factor" DECIMAL(19,6) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unit_conversions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category_id" UUID,
    "unit_id" UUID NOT NULL,
    "is_stock_tracked" BOOLEAN NOT NULL DEFAULT true,
    "cost_price" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "selling_price" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "cost_price" DECIMAL(19,4),
    "selling_price" DECIMAL(19,4),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "barcodes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "barcodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_locations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "warehouse_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "qty_on_hand" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "qty_reserved" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "avg_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_ledger" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "company_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "location_id" UUID,
    "movement_type" TEXT NOT NULL,
    "qty_change" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4) NOT NULL,
    "balance_after" DECIMAL(19,4) NOT NULL,
    "ref_type" TEXT NOT NULL,
    "ref_id" TEXT NOT NULL,
    "ref_no" TEXT,
    "line_ref" TEXT,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "qty_reserved" DECIMAL(19,4) NOT NULL,
    "qty_open" DECIMAL(19,4) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "ref_type" TEXT NOT NULL,
    "ref_id" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reorder_levels" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "reorder_level" DECIMAL(19,4) NOT NULL,
    "reorder_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "reorder_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "transfer_no" TEXT NOT NULL,
    "from_warehouse_id" UUID NOT NULL,
    "to_warehouse_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "note" TEXT,
    "dispatched_at" TIMESTAMPTZ,
    "dispatched_by" UUID,
    "received_at" TIMESTAMPTZ,
    "received_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4),

    CONSTRAINT "stock_transfer_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "adjustment_no" TEXT NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "note" TEXT,
    "workflow_instance_id" UUID,
    "posted_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustment_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "adjustment_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "qty_change" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4),

    CONSTRAINT "stock_adjustment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_categories_parent_id_idx" ON "product_categories"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_categories_company_id_code_key" ON "product_categories"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "units_company_id_code_key" ON "units"("company_id", "code");

-- CreateIndex
CREATE INDEX "unit_conversions_to_unit_id_idx" ON "unit_conversions"("to_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "unit_conversions_company_id_from_unit_id_to_unit_id_key" ON "unit_conversions"("company_id", "from_unit_id", "to_unit_id");

-- CreateIndex
CREATE INDEX "products_company_id_is_active_idx" ON "products"("company_id", "is_active");

-- CreateIndex
CREATE INDEX "products_category_id_idx" ON "products"("category_id");

-- CreateIndex
CREATE INDEX "products_unit_id_idx" ON "products"("unit_id");

-- CreateIndex
CREATE INDEX "product_variants_product_id_idx" ON "product_variants"("product_id");

-- CreateIndex
CREATE INDEX "barcodes_variant_id_idx" ON "barcodes"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "barcodes_company_id_code_key" ON "barcodes"("company_id", "code");

-- CreateIndex
CREATE INDEX "warehouses_branch_id_idx" ON "warehouses"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_company_id_code_key" ON "warehouses"("company_id", "code");

-- CreateIndex
CREATE INDEX "warehouse_locations_company_id_idx" ON "warehouse_locations"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_locations_warehouse_id_code_key" ON "warehouse_locations"("warehouse_id", "code");

-- CreateIndex
CREATE INDEX "stock_balances_company_id_warehouse_id_idx" ON "stock_balances"("company_id", "warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_balances_variant_id_warehouse_id_key" ON "stock_balances"("variant_id", "warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_ledger_seq_key" ON "stock_ledger"("seq");

-- CreateIndex
CREATE INDEX "stock_ledger_company_id_created_at_idx" ON "stock_ledger"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_ledger_variant_id_warehouse_id_idx" ON "stock_ledger"("variant_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_ledger_ref_type_ref_id_idx" ON "stock_ledger"("ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "stock_ledger_warehouse_id_idx" ON "stock_ledger"("warehouse_id");

-- CreateIndex
CREATE INDEX "stock_ledger_location_id_idx" ON "stock_ledger"("location_id");

-- CreateIndex
CREATE INDEX "stock_reservations_company_id_status_idx" ON "stock_reservations"("company_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_variant_id_warehouse_id_idx" ON "stock_reservations"("variant_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_reservations_ref_type_ref_id_idx" ON "stock_reservations"("ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "stock_reservations_warehouse_id_idx" ON "stock_reservations"("warehouse_id");

-- CreateIndex
CREATE INDEX "reorder_levels_company_id_idx" ON "reorder_levels"("company_id");

-- CreateIndex
CREATE INDEX "reorder_levels_warehouse_id_idx" ON "reorder_levels"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "reorder_levels_variant_id_warehouse_id_key" ON "reorder_levels"("variant_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_transfers_company_id_status_idx" ON "stock_transfers"("company_id", "status");

-- CreateIndex
CREATE INDEX "stock_transfers_from_warehouse_id_idx" ON "stock_transfers"("from_warehouse_id");

-- CreateIndex
CREATE INDEX "stock_transfers_to_warehouse_id_idx" ON "stock_transfers"("to_warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_company_id_transfer_no_key" ON "stock_transfers"("company_id", "transfer_no");

-- CreateIndex
CREATE INDEX "stock_transfer_lines_company_id_idx" ON "stock_transfer_lines"("company_id");

-- CreateIndex
CREATE INDEX "stock_transfer_lines_variant_id_idx" ON "stock_transfer_lines"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_lines_transfer_id_variant_id_key" ON "stock_transfer_lines"("transfer_id", "variant_id");

-- CreateIndex
CREATE INDEX "stock_adjustments_company_id_status_idx" ON "stock_adjustments"("company_id", "status");

-- CreateIndex
CREATE INDEX "stock_adjustments_warehouse_id_idx" ON "stock_adjustments"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_company_id_adjustment_no_key" ON "stock_adjustments"("company_id", "adjustment_no");

-- CreateIndex
CREATE INDEX "stock_adjustment_lines_company_id_idx" ON "stock_adjustment_lines"("company_id");

-- CreateIndex
CREATE INDEX "stock_adjustment_lines_variant_id_idx" ON "stock_adjustment_lines"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustment_lines_adjustment_id_variant_id_key" ON "stock_adjustment_lines"("adjustment_id", "variant_id");

-- AddForeignKey
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_from_unit_id_fkey" FOREIGN KEY ("from_unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_to_unit_id_fkey" FOREIGN KEY ("to_unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcodes" ADD CONSTRAINT "barcodes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcodes" ADD CONSTRAINT "barcodes_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_locations" ADD CONSTRAINT "warehouse_locations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_locations" ADD CONSTRAINT "warehouse_locations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "warehouse_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reorder_levels" ADD CONSTRAINT "reorder_levels_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reorder_levels" ADD CONSTRAINT "reorder_levels_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reorder_levels" ADD CONSTRAINT "reorder_levels_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_from_warehouse_id_fkey" FOREIGN KEY ("from_warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_to_warehouse_id_fkey" FOREIGN KEY ("to_warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_lines" ADD CONSTRAINT "stock_transfer_lines_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_lines" ADD CONSTRAINT "stock_transfer_lines_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "stock_adjustments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ============================ integrity rules (hand-written) ============================

-- ---- master data ----
ALTER TABLE product_categories ADD CONSTRAINT product_categories_not_self_parent CHECK (parent_id IS NULL OR parent_id <> id);
ALTER TABLE units ADD CONSTRAINT units_decimals_valid CHECK (decimals BETWEEN 0 AND 4);
ALTER TABLE unit_conversions ADD CONSTRAINT unit_conversions_factor_positive CHECK (factor > 0);
ALTER TABLE unit_conversions ADD CONSTRAINT unit_conversions_distinct_units CHECK (from_unit_id <> to_unit_id);

ALTER TABLE products ADD CONSTRAINT products_prices_valid CHECK (cost_price >= 0 AND selling_price >= 0);
-- Product code and variant SKU are unique per company among live (not soft-deleted) rows.
CREATE UNIQUE INDEX products_company_code_live ON products (company_id, code) WHERE deleted_at IS NULL;
ALTER TABLE product_variants ADD CONSTRAINT product_variants_prices_valid
  CHECK ((cost_price IS NULL OR cost_price >= 0) AND (selling_price IS NULL OR selling_price >= 0));
CREATE UNIQUE INDEX product_variants_company_sku_live ON product_variants (company_id, sku) WHERE deleted_at IS NULL;
-- Exactly one default variant per product (the one created with the product).
CREATE UNIQUE INDEX product_variants_one_default ON product_variants (product_id) WHERE is_default AND deleted_at IS NULL;
-- One primary barcode per variant.
CREATE UNIQUE INDEX barcodes_one_primary ON barcodes (variant_id) WHERE is_primary;

-- ---- stock ----
ALTER TABLE stock_balances ADD CONSTRAINT stock_balances_reserved_nonneg CHECK (qty_reserved >= 0);
ALTER TABLE stock_balances ADD CONSTRAINT stock_balances_cost_nonneg CHECK (avg_cost >= 0);
-- qty_on_hand may go negative only when the company enables inventory.allowNegativeStock; the service enforces
-- that rule under a row lock (a CHECK cannot read company settings).

ALTER TABLE stock_ledger ADD CONSTRAINT stock_ledger_movement_valid
  CHECK (movement_type IN ('opening', 'receipt', 'issue', 'return_in', 'return_out', 'adjustment', 'transfer_out', 'transfer_in'));
ALTER TABLE stock_ledger ADD CONSTRAINT stock_ledger_qty_nonzero CHECK (qty_change <> 0);
ALTER TABLE stock_ledger ADD CONSTRAINT stock_ledger_cost_nonneg CHECK (unit_cost >= 0);
-- Direction must match the movement type (a "receipt" can never reduce stock).
ALTER TABLE stock_ledger ADD CONSTRAINT stock_ledger_direction_valid CHECK (
  (movement_type IN ('opening', 'receipt', 'return_in', 'transfer_in') AND qty_change > 0)
  OR (movement_type IN ('issue', 'return_out', 'transfer_out') AND qty_change < 0)
  OR movement_type = 'adjustment');
-- A caller-supplied line reference posts at most once (idempotent retries).
CREATE UNIQUE INDEX stock_ledger_line_ref_once ON stock_ledger (company_id, ref_type, ref_id, line_ref) WHERE line_ref IS NOT NULL;

ALTER TABLE stock_reservations ADD CONSTRAINT stock_reservations_status_valid CHECK (status IN ('active', 'released', 'fulfilled'));
ALTER TABLE stock_reservations ADD CONSTRAINT stock_reservations_qty_valid CHECK (qty_reserved > 0 AND qty_open >= 0 AND qty_open <= qty_reserved);
ALTER TABLE stock_reservations ADD CONSTRAINT stock_reservations_open_matches_status CHECK ((status = 'active') = (qty_open > 0));

ALTER TABLE reorder_levels ADD CONSTRAINT reorder_levels_valid CHECK (reorder_level >= 0 AND reorder_qty >= 0);

ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_status_valid CHECK (status IN ('draft', 'in_transit', 'received', 'cancelled'));
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_distinct_warehouses CHECK (from_warehouse_id <> to_warehouse_id);
ALTER TABLE stock_transfer_lines ADD CONSTRAINT stock_transfer_lines_qty_positive CHECK (qty > 0);

ALTER TABLE stock_adjustments ADD CONSTRAINT stock_adjustments_status_valid CHECK (status IN ('draft', 'pending_approval', 'posted', 'rejected', 'cancelled'));
ALTER TABLE stock_adjustments ADD CONSTRAINT stock_adjustments_reason_valid CHECK (reason IN ('count', 'damage', 'loss', 'found', 'expiry', 'other'));
ALTER TABLE stock_adjustment_lines ADD CONSTRAINT stock_adjustment_lines_qty_nonzero CHECK (qty_change <> 0);
ALTER TABLE stock_adjustment_lines ADD CONSTRAINT stock_adjustment_lines_cost_valid CHECK (unit_cost IS NULL OR unit_cost >= 0);

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'product_categories', 'units', 'unit_conversions', 'products', 'product_variants', 'barcodes', 'warehouses',
    'warehouse_locations', 'stock_balances', 'stock_ledger', 'stock_reservations', 'reorder_levels',
    'stock_transfers', 'stock_transfer_lines', 'stock_adjustments', 'stock_adjustment_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- The stock ledger is append-only: balances are derived, corrections are new (reversing) rows ----
REVOKE UPDATE, DELETE, TRUNCATE ON stock_ledger FROM erp_app;
CREATE FUNCTION stock_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_ledger is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER stock_ledger_no_update BEFORE UPDATE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION stock_ledger_immutable();
-- Balances are never deleted either.
REVOKE DELETE, TRUNCATE ON stock_balances FROM erp_app;
