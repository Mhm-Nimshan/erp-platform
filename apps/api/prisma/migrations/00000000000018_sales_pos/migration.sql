-- CreateTable
CREATE TABLE "sales_quotations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "quote_no" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "quote_date" DATE NOT NULL,
    "valid_until" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "workflow_instance_id" UUID,
    "sales_rep_id" UUID,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_quotation_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "quotation_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "description" TEXT,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_price" DECIMAL(19,4) NOT NULL,
    "discount_percent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "sales_quotation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "order_no" TEXT NOT NULL,
    "quotation_id" UUID,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "order_date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "sales_rep_id" UUID,
    "commission_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sales_order_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "description" TEXT,
    "qty_ordered" DECIMAL(19,4) NOT NULL,
    "qty_delivered" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "reservation_id" UUID,
    "unit_price" DECIMAL(19,4) NOT NULL,
    "discount_percent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_deliveries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "delivery_no" TEXT NOT NULL,
    "sales_order_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "delivery_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'posted',
    "notes" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_delivery_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "sales_order_line_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "qty_delivered" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sales_delivery_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "invoice_no" TEXT NOT NULL,
    "sales_order_id" UUID,
    "customer_id" UUID NOT NULL,
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(19,4) NOT NULL,
    "discount_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(19,4) NOT NULL,
    "paid_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "sales_rep_id" UUID,
    "commission_amt" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "issued_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "variant_id" UUID,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_price" DECIMAL(19,4) NOT NULL,
    "discount_percent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "sales_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_credit_notes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "credit_no" TEXT NOT NULL,
    "invoice_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "credit_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "total_amount" DECIMAL(19,4) NOT NULL,
    "restock" BOOLEAN NOT NULL DEFAULT false,
    "warehouse_id" UUID,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_registers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pos_registers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_receipt_templates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'thermal_80mm',
    "header_text" TEXT,
    "footer_text" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pos_receipt_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_shifts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "shift_no" TEXT NOT NULL,
    "cashier_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ,
    "opening_float" DECIMAL(19,4) NOT NULL,
    "expected_cash" DECIMAL(19,4),
    "actual_cash" DECIMAL(19,4),
    "variance" DECIMAL(19,4),
    "status" TEXT NOT NULL DEFAULT 'open',
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "pos_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_cash_movements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sales" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "customer_id" UUID,
    "device_id" TEXT,
    "is_offline" BOOLEAN NOT NULL DEFAULT false,
    "sync_status" TEXT NOT NULL DEFAULT 'synced',
    "conflict_details" JSONB,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(19,4) NOT NULL,
    "discount_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(19,4) NOT NULL,
    "cogs_amount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "loyalty_earned" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "sold_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sale_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_price" DECIMAL(19,4) NOT NULL,
    "unit_cost" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "pos_sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "reference" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_refunds" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "refund_no" TEXT NOT NULL,
    "sale_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "refund_method" TEXT NOT NULL,
    "total_amount" DECIMAL(19,4) NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_ledger" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "points" DECIMAL(19,4) NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_quotations_company_id_status_idx" ON "sales_quotations"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_quotations_company_id_quote_no_key" ON "sales_quotations"("company_id", "quote_no");

-- CreateIndex
CREATE INDEX "sales_quotation_lines_quotation_id_idx" ON "sales_quotation_lines"("quotation_id");

-- CreateIndex
CREATE INDEX "sales_orders_company_id_status_idx" ON "sales_orders"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_company_id_order_no_key" ON "sales_orders"("company_id", "order_no");

-- CreateIndex
CREATE INDEX "sales_order_lines_sales_order_id_idx" ON "sales_order_lines"("sales_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_deliveries_company_id_delivery_no_key" ON "sales_deliveries"("company_id", "delivery_no");

-- CreateIndex
CREATE INDEX "sales_delivery_lines_delivery_id_idx" ON "sales_delivery_lines"("delivery_id");

-- CreateIndex
CREATE INDEX "sales_invoices_company_id_status_idx" ON "sales_invoices"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_company_id_invoice_no_key" ON "sales_invoices"("company_id", "invoice_no");

-- CreateIndex
CREATE INDEX "sales_invoice_lines_invoice_id_idx" ON "sales_invoice_lines"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_credit_notes_company_id_credit_no_key" ON "sales_credit_notes"("company_id", "credit_no");

-- CreateIndex
CREATE UNIQUE INDEX "pos_registers_company_id_code_key" ON "pos_registers"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "pos_receipt_templates_company_id_name_key" ON "pos_receipt_templates"("company_id", "name");

-- CreateIndex
CREATE INDEX "pos_shifts_register_id_status_idx" ON "pos_shifts"("register_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pos_shifts_company_id_shift_no_key" ON "pos_shifts"("company_id", "shift_no");

-- CreateIndex
CREATE INDEX "pos_cash_movements_shift_id_idx" ON "pos_cash_movements"("shift_id");

-- CreateIndex
CREATE INDEX "pos_sales_company_id_shift_id_idx" ON "pos_sales"("company_id", "shift_id");

-- CreateIndex
CREATE INDEX "pos_sales_company_id_sync_status_idx" ON "pos_sales"("company_id", "sync_status");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sales_company_id_receipt_no_key" ON "pos_sales"("company_id", "receipt_no");

-- CreateIndex
CREATE INDEX "pos_sale_lines_sale_id_idx" ON "pos_sale_lines"("sale_id");

-- CreateIndex
CREATE INDEX "pos_payments_sale_id_idx" ON "pos_payments"("sale_id");

-- CreateIndex
CREATE INDEX "pos_refunds_sale_id_idx" ON "pos_refunds"("sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_refunds_company_id_refund_no_key" ON "pos_refunds"("company_id", "refund_no");

-- CreateIndex
CREATE INDEX "loyalty_ledger_company_id_customer_id_idx" ON "loyalty_ledger"("company_id", "customer_id");

-- AddForeignKey
ALTER TABLE "sales_quotation_lines" ADD CONSTRAINT "sales_quotation_lines_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "sales_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_deliveries" ADD CONSTRAINT "sales_deliveries_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_delivery_lines" ADD CONSTRAINT "sales_delivery_lines_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "sales_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_credit_notes" ADD CONSTRAINT "sales_credit_notes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_shifts" ADD CONSTRAINT "pos_shifts_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "pos_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_cash_movements" ADD CONSTRAINT "pos_cash_movements_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sales" ADD CONSTRAINT "pos_sales_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale_lines" ADD CONSTRAINT "pos_sale_lines_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pos_sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_payments" ADD CONSTRAINT "pos_payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pos_sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pos_sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================
ALTER TABLE sales_quotations ADD CONSTRAINT sales_quotations_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_quotations ADD CONSTRAINT sales_quotations_customer_fkey FOREIGN KEY (customer_id) REFERENCES crm_customers(id);
ALTER TABLE sales_quotation_lines ADD CONSTRAINT sales_quotation_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_quotation_lines ADD CONSTRAINT sales_quotation_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_customer_fkey FOREIGN KEY (customer_id) REFERENCES crm_customers(id);
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE sales_order_lines ADD CONSTRAINT sales_order_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_order_lines ADD CONSTRAINT sales_order_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE sales_deliveries ADD CONSTRAINT sales_deliveries_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_deliveries ADD CONSTRAINT sales_deliveries_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE sales_delivery_lines ADD CONSTRAINT sales_delivery_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_customer_fkey FOREIGN KEY (customer_id) REFERENCES crm_customers(id);
ALTER TABLE sales_invoice_lines ADD CONSTRAINT sales_invoice_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_credit_notes ADD CONSTRAINT sales_credit_notes_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE sales_credit_notes ADD CONSTRAINT sales_credit_notes_customer_fkey FOREIGN KEY (customer_id) REFERENCES crm_customers(id);
ALTER TABLE pos_registers ADD CONSTRAINT pos_registers_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_registers ADD CONSTRAINT pos_registers_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE pos_registers ADD CONSTRAINT pos_registers_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE pos_receipt_templates ADD CONSTRAINT pos_receipt_templates_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_shifts ADD CONSTRAINT pos_shifts_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_shifts ADD CONSTRAINT pos_shifts_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE pos_cash_movements ADD CONSTRAINT pos_cash_movements_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_branch_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_warehouse_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_customer_fkey FOREIGN KEY (customer_id) REFERENCES crm_customers(id);
ALTER TABLE pos_sale_lines ADD CONSTRAINT pos_sale_lines_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_sale_lines ADD CONSTRAINT pos_sale_lines_variant_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id);
ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE pos_refunds ADD CONSTRAINT pos_refunds_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE loyalty_ledger ADD CONSTRAINT loyalty_ledger_company_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE loyalty_ledger ADD CONSTRAINT loyalty_ledger_customer_fkey FOREIGN KEY (customer_id) REFERENCES crm_customers(id);

ALTER TABLE sales_quotations ADD CONSTRAINT sales_quotations_status_valid CHECK (status IN ('draft', 'pending_approval', 'approved', 'sent', 'converted', 'expired', 'rejected', 'cancelled'));
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_status_valid CHECK (status IN ('draft', 'confirmed', 'partially_delivered', 'delivered', 'invoiced', 'cancelled'));
ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_status_valid CHECK (status IN ('draft', 'issued', 'partially_paid', 'paid', 'voided'));
ALTER TABLE pos_shifts ADD CONSTRAINT pos_shifts_status_valid CHECK (status IN ('open', 'closed', 'reconciled'));
ALTER TABLE pos_cash_movements ADD CONSTRAINT pos_cash_movements_kind_valid CHECK (kind IN ('cash_in', 'cash_out'));
ALTER TABLE pos_cash_movements ADD CONSTRAINT pos_cash_movements_amt_pos CHECK (amount > 0);
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_status_valid CHECK (status IN ('held', 'completed', 'refunded', 'partially_refunded', 'voided'));
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_sync_valid CHECK (sync_status IN ('synced', 'conflict'));
ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_method_valid CHECK (method IN ('cash', 'card', 'bank_transfer', 'digital'));
ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_amt_pos CHECK (amount > 0);
ALTER TABLE pos_refunds ADD CONSTRAINT pos_refunds_status_valid CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE loyalty_ledger ADD CONSTRAINT loyalty_ledger_kind_valid CHECK (kind IN ('earn', 'redeem', 'reversal', 'adjustment'));

-- At most one open shift per register
CREATE UNIQUE INDEX pos_shifts_one_open_per_register ON pos_shifts (register_id) WHERE status = 'open';

-- Row Level Security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'sales_quotations', 'sales_quotation_lines', 'sales_orders', 'sales_order_lines',
    'sales_deliveries', 'sales_delivery_lines', 'sales_invoices', 'sales_invoice_lines', 'sales_credit_notes',
    'pos_registers', 'pos_receipt_templates', 'pos_shifts', 'pos_cash_movements',
    'pos_sales', 'pos_sale_lines', 'pos_payments', 'pos_refunds', 'loyalty_ledger'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- Issued sales invoices cannot have totals/customer/dates altered (only status/paid_amount)
CREATE FUNCTION sales_invoices_immutable_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('issued', 'partially_paid', 'paid', 'voided') AND (
       NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
       OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date) THEN
    RAISE EXCEPTION 'issued sales invoices are immutable; issue a credit note instead' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sales_invoices_immutable_upd BEFORE UPDATE ON sales_invoices
  FOR EACH ROW EXECUTE FUNCTION sales_invoices_immutable_guard();

-- Loyalty ledger is append-only
REVOKE UPDATE, DELETE, TRUNCATE ON loyalty_ledger FROM erp_app;
CREATE FUNCTION loyalty_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'loyalty_ledger is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER loyalty_ledger_no_update BEFORE UPDATE ON loyalty_ledger
  FOR EACH ROW EXECUTE FUNCTION loyalty_ledger_immutable();
