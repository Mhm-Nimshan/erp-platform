-- AlterTable: add standard cheque & bank fields to supplier_payments
ALTER TABLE "supplier_payments"
  ADD COLUMN "bank_account_id" UUID,
  ADD COLUMN "bank_name" TEXT,
  ADD COLUMN "bank_branch" TEXT,
  ADD COLUMN "cheque_no" TEXT,
  ADD COLUMN "cheque_date" DATE,
  ADD COLUMN "cheque_status" TEXT;

ALTER TABLE "supplier_payments"
  ADD CONSTRAINT "supplier_payments_bank_account_fkey"
  FOREIGN KEY ("bank_account_id") REFERENCES "fin_bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "supplier_payments"
  ADD CONSTRAINT "supplier_payments_cheque_status_valid"
  CHECK (cheque_status IS NULL OR cheque_status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled'));

CREATE INDEX "supplier_payments_company_id_cheque_no_idx" ON "supplier_payments"("company_id", "cheque_no");

-- AlterTable: add standard cheque & bank fields to fin_payments
ALTER TABLE "fin_payments"
  ADD COLUMN "bank_account_id" UUID,
  ADD COLUMN "bank_name" TEXT,
  ADD COLUMN "bank_branch" TEXT,
  ADD COLUMN "cheque_no" TEXT,
  ADD COLUMN "cheque_date" DATE,
  ADD COLUMN "cheque_status" TEXT;

ALTER TABLE "fin_payments"
  ADD CONSTRAINT "fin_payments_bank_account_fkey"
  FOREIGN KEY ("bank_account_id") REFERENCES "fin_bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "fin_payments"
  ADD CONSTRAINT "fin_payments_cheque_status_valid"
  CHECK (cheque_status IS NULL OR cheque_status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled'));

CREATE INDEX "fin_payments_company_id_cheque_no_idx" ON "fin_payments"("company_id", "cheque_no");

-- CreateTable: sales_payments (standard Accounts Receivable / Customer Invoice Payments)
CREATE TABLE "sales_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "payment_no" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "sales_invoice_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "bank_account_id" UUID,
    "bank_name" TEXT,
    "bank_branch" TEXT,
    "cheque_no" TEXT,
    "cheque_date" DATE,
    "cheque_status" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'posted',
    "voided_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sales_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_payments_company_id_payment_no_key" ON "sales_payments"("company_id", "payment_no");
CREATE INDEX "sales_payments_company_id_status_idx" ON "sales_payments"("company_id", "status");
CREATE INDEX "sales_payments_sales_invoice_id_idx" ON "sales_payments"("sales_invoice_id");
CREATE INDEX "sales_payments_customer_id_idx" ON "sales_payments"("customer_id");
CREATE INDEX "sales_payments_company_id_cheque_no_idx" ON "sales_payments"("company_id", "cheque_no");

-- AddForeignKey
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_company_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_branch_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "crm_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_sales_invoice_id_fkey"
  FOREIGN KEY ("sales_invoice_id") REFERENCES "sales_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_bank_account_fkey"
  FOREIGN KEY ("bank_account_id") REFERENCES "fin_bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check constraints
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_amount_pos" CHECK (amount > 0);
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_method_valid"
  CHECK (method IN ('cash', 'bank_transfer', 'cheque', 'card', 'other'));
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_status_valid"
  CHECK (status IN ('posted', 'voided'));
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_cheque_status_valid"
  CHECK (cheque_status IS NULL OR cheque_status IN ('pending', 'deposited', 'cleared', 'bounced', 'cancelled'));

-- Row Level Security
ALTER TABLE "sales_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "sales_payments"
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
