-- AlterTable: track paid_amount and allow partially_paid status on supplier_invoices
ALTER TABLE "supplier_invoices" ADD COLUMN "paid_amount" DECIMAL(19,4) NOT NULL DEFAULT 0;

ALTER TABLE "supplier_invoices" DROP CONSTRAINT IF EXISTS "supplier_invoices_status_valid";
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_status_valid"
  CHECK (status IN ('draft', 'approved', 'partially_paid', 'paid', 'voided'));
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_paid_nonneg"
  CHECK (paid_amount >= 0);

-- CreateTable: supplier_payments
CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "payment_no" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_invoice_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'posted',
    "voided_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_payment_no_key" ON "supplier_payments"("company_id", "payment_no");
CREATE INDEX "supplier_payments_company_id_status_idx" ON "supplier_payments"("company_id", "status");
CREATE INDEX "supplier_payments_supplier_invoice_id_idx" ON "supplier_payments"("supplier_invoice_id");
CREATE INDEX "supplier_payments_supplier_id_idx" ON "supplier_payments"("supplier_id");

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_company_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_branch_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplier_invoice_id_fkey"
  FOREIGN KEY ("supplier_invoice_id") REFERENCES "supplier_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Check constraints
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_amount_pos" CHECK (amount > 0);
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_method_valid"
  CHECK (method IN ('cash', 'bank_transfer', 'cheque', 'card', 'other'));
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_status_valid"
  CHECK (status IN ('posted', 'voided'));

-- Row Level Security
ALTER TABLE "supplier_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "supplier_payments"
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
