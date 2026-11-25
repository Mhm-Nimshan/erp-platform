-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "supplier_no" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "registration_no" TEXT,
    "tax_id" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "payment_term_days" INTEGER NOT NULL DEFAULT 30,
    "currency" CHAR(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_contacts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "supplier_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requisitions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "req_no" TEXT NOT NULL,
    "requested_by" UUID NOT NULL,
    "needed_by" DATE,
    "justification" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "workflow_instance_id" UUID,
    "estimated_total" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "purchase_requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requisition_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "requisition_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "description" TEXT,
    "qty" DECIMAL(19,4) NOT NULL,
    "estimated_unit_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_requisition_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfqs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "rfq_no" TEXT NOT NULL,
    "requisition_id" UUID,
    "title" TEXT NOT NULL,
    "due_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'open',
    "items" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "rfqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_quotations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "rfq_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "quote_ref" TEXT,
    "currency" CHAR(3) NOT NULL,
    "total_amount" DECIMAL(19,4) NOT NULL,
    "lead_time_days" INTEGER,
    "valid_until" DATE,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "is_selected" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "po_no" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "requisition_id" UUID,
    "order_date" DATE NOT NULL,
    "expected_date" DATE,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "workflow_instance_id" UUID,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "description" TEXT,
    "qty_ordered" DECIMAL(19,4) NOT NULL,
    "qty_received" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "qty_invoiced" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "unit_cost" DECIMAL(19,4) NOT NULL,
    "tax_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_received_notes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "grn_no" TEXT NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "received_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "total_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "posted_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "goods_received_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_received_note_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "grn_id" UUID NOT NULL,
    "purchase_order_line_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "qty_received" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4) NOT NULL,
    "batch_no" TEXT,
    "expiry_date" DATE,

    CONSTRAINT "goods_received_note_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_invoices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "invoice_no" TEXT NOT NULL,
    "supplier_ref" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_order_id" UUID,
    "grn_id" UUID,
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(19,4) NOT NULL,
    "tax_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(19,4) NOT NULL,
    "match_status" TEXT NOT NULL DEFAULT 'not_applicable',
    "match_details" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "approved_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "supplier_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_invoice_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "supplier_invoice_id" UUID NOT NULL,
    "purchase_order_line_id" UUID,
    "variant_id" UUID,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4) NOT NULL,
    "tax_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "supplier_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_returns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "return_no" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "grn_id" UUID,
    "return_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "total_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "posted_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_return_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "purchase_return_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "purchase_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "suppliers_company_id_status_idx" ON "suppliers"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_company_id_supplier_no_key" ON "suppliers"("company_id", "supplier_no");

-- CreateIndex
CREATE INDEX "supplier_contacts_supplier_id_idx" ON "supplier_contacts"("supplier_id");

-- CreateIndex
CREATE INDEX "purchase_requisitions_company_id_status_idx" ON "purchase_requisitions"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requisitions_company_id_req_no_key" ON "purchase_requisitions"("company_id", "req_no");

-- CreateIndex
CREATE INDEX "purchase_requisition_lines_requisition_id_idx" ON "purchase_requisition_lines"("requisition_id");

-- CreateIndex
CREATE UNIQUE INDEX "rfqs_company_id_rfq_no_key" ON "rfqs"("company_id", "rfq_no");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_quotations_rfq_id_supplier_id_key" ON "supplier_quotations"("rfq_id", "supplier_id");

-- CreateIndex
CREATE INDEX "purchase_orders_company_id_status_idx" ON "purchase_orders"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_company_id_po_no_key" ON "purchase_orders"("company_id", "po_no");

-- CreateIndex
CREATE INDEX "purchase_order_lines_purchase_order_id_idx" ON "purchase_order_lines"("purchase_order_id");

-- CreateIndex
CREATE INDEX "goods_received_notes_purchase_order_id_idx" ON "goods_received_notes"("purchase_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_received_notes_company_id_grn_no_key" ON "goods_received_notes"("company_id", "grn_no");

-- CreateIndex
CREATE INDEX "goods_received_note_lines_grn_id_idx" ON "goods_received_note_lines"("grn_id");

-- CreateIndex
CREATE INDEX "supplier_invoices_company_id_status_idx" ON "supplier_invoices"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_company_id_invoice_no_key" ON "supplier_invoices"("company_id", "invoice_no");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_company_id_supplier_id_supplier_ref_key" ON "supplier_invoices"("company_id", "supplier_id", "supplier_ref");

-- CreateIndex
CREATE INDEX "supplier_invoice_lines_supplier_invoice_id_idx" ON "supplier_invoice_lines"("supplier_invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_company_id_return_no_key" ON "purchase_returns"("company_id", "return_no");

-- CreateIndex
CREATE INDEX "purchase_return_lines_purchase_return_id_idx" ON "purchase_return_lines"("purchase_return_id");

-- AddForeignKey
ALTER TABLE "supplier_contacts" ADD CONSTRAINT "supplier_contacts_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisition_lines" ADD CONSTRAINT "purchase_requisition_lines_requisition_id_fkey" FOREIGN KEY ("requisition_id") REFERENCES "purchase_requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quotations" ADD CONSTRAINT "supplier_quotations_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_received_notes" ADD CONSTRAINT "goods_received_notes_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_received_notes" ADD CONSTRAINT "goods_received_notes_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_received_note_lines" ADD CONSTRAINT "goods_received_note_lines_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "goods_received_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_invoice_lines" ADD CONSTRAINT "supplier_invoice_lines_supplier_invoice_id_fkey" FOREIGN KEY ("supplier_invoice_id") REFERENCES "supplier_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_purchase_return_id_fkey" FOREIGN KEY ("purchase_return_id") REFERENCES "purchase_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================
ALTER TABLE suppliers ADD CONSTRAINT suppliers_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE supplier_contacts ADD CONSTRAINT supplier_contacts_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_requisitions ADD CONSTRAINT purchase_requisitions_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_requisitions ADD CONSTRAINT purchase_requisitions_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE purchase_requisition_lines ADD CONSTRAINT purchase_requisition_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_requisition_lines ADD CONSTRAINT purchase_requisition_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE rfqs ADD CONSTRAINT rfqs_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE supplier_quotations ADD CONSTRAINT supplier_quotations_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE purchase_order_lines ADD CONSTRAINT purchase_order_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_order_lines ADD CONSTRAINT purchase_order_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE goods_received_notes ADD CONSTRAINT goods_received_notes_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE goods_received_notes ADD CONSTRAINT goods_received_notes_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE goods_received_note_lines ADD CONSTRAINT goods_received_note_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE goods_received_note_lines ADD CONSTRAINT goods_received_note_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE supplier_invoices ADD CONSTRAINT supplier_invoices_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE supplier_invoice_lines ADD CONSTRAINT supplier_invoice_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_returns ADD CONSTRAINT purchase_returns_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_returns ADD CONSTRAINT purchase_returns_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE purchase_return_lines ADD CONSTRAINT purchase_return_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE purchase_return_lines ADD CONSTRAINT purchase_return_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);

ALTER TABLE suppliers ADD CONSTRAINT suppliers_status_valid CHECK (status IN ('active', 'inactive'));
ALTER TABLE purchase_requisitions ADD CONSTRAINT purchase_requisitions_status_valid CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'ordered', 'cancelled'));
ALTER TABLE purchase_requisition_lines ADD CONSTRAINT purchase_requisition_lines_qty_pos CHECK (qty > 0);
ALTER TABLE rfqs ADD CONSTRAINT rfqs_status_valid CHECK (status IN ('open', 'closed', 'awarded', 'cancelled'));
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_status_valid CHECK (status IN ('draft', 'pending_approval', 'approved', 'partially_received', 'received', 'closed', 'cancelled'));
ALTER TABLE purchase_order_lines ADD CONSTRAINT purchase_order_lines_qty_pos CHECK (qty_ordered > 0 AND qty_received >= 0 AND qty_invoiced >= 0);
ALTER TABLE goods_received_notes ADD CONSTRAINT goods_received_notes_status_valid CHECK (status IN ('draft', 'posted', 'cancelled'));
ALTER TABLE goods_received_note_lines ADD CONSTRAINT goods_received_note_lines_qty_pos CHECK (qty_received > 0);
ALTER TABLE supplier_invoices ADD CONSTRAINT supplier_invoices_status_valid CHECK (status IN ('draft', 'approved', 'paid', 'voided'));
ALTER TABLE supplier_invoices ADD CONSTRAINT supplier_invoices_match_valid CHECK (match_status IN ('matched', 'variance_warning', 'mismatch', 'not_applicable'));
ALTER TABLE purchase_returns ADD CONSTRAINT purchase_returns_status_valid CHECK (status IN ('draft', 'posted', 'cancelled'));
ALTER TABLE purchase_return_lines ADD CONSTRAINT purchase_return_lines_qty_pos CHECK (qty > 0);

-- Row Level Security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'suppliers', 'supplier_contacts', 'purchase_requisitions', 'purchase_requisition_lines',
    'rfqs', 'supplier_quotations', 'purchase_orders', 'purchase_order_lines',
    'goods_received_notes', 'goods_received_note_lines', 'supplier_invoices', 'supplier_invoice_lines',
    'purchase_returns', 'purchase_return_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;
