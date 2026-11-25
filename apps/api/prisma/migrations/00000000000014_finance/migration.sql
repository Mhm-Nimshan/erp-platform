-- CreateTable
CREATE TABLE "gl_account_categories" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cash_flow_section" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gl_account_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gl_accounts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "category_id" UUID,
    "parent_id" UUID,
    "is_postable" BOOLEAN NOT NULL DEFAULT true,
    "normal_balance" TEXT NOT NULL,
    "is_cash" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "gl_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_years" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_periods" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "fiscal_year_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "closed_at" TIMESTAMPTZ,
    "closed_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_no" TEXT,
    "entry_date" DATE NOT NULL,
    "period_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "source_type" TEXT,
    "source_id" TEXT,
    "reverses_id" UUID,
    "reversed_by_id" UUID,
    "description" TEXT NOT NULL,
    "posted_at" TIMESTAMPTZ,
    "posted_by" UUID,
    "created_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "credit" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "memo" TEXT,
    "branch_id" UUID,
    "department_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posting_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_at" TIMESTAMPTZ,

    CONSTRAINT "posting_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posting_failures" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "event_id" UUID,
    "event_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "error_code" TEXT NOT NULL,
    "error_message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "last_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ,
    "journal_entry_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "posting_failures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_bank_accounts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "gl_account_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "branch_name" TEXT,
    "account_number_enc" TEXT NOT NULL,
    "account_number_hash" TEXT NOT NULL,
    "account_number_last4" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fin_bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_tax_codes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rate" DECIMAL(9,6) NOT NULL,
    "is_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "input_account_id" UUID,
    "output_account_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fin_tax_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_subledger_docs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "ledger" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "party_name" TEXT NOT NULL,
    "doc_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "allocated" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reference" TEXT,
    "description" TEXT,
    "source_type" TEXT,
    "source_id" TEXT,
    "journal_entry_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fin_subledger_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "direction" TEXT NOT NULL,
    "payment_no" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "party_name" TEXT NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "allocated" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "cash_account_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'posted',
    "source_type" TEXT,
    "source_id" TEXT,
    "journal_entry_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fin_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_allocations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "payment_id" UUID,
    "from_doc_id" UUID,
    "to_doc_id" UUID NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "allocated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "allocated_by" UUID,

    CONSTRAINT "fin_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_reconciliations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "bank_account_id" UUID NOT NULL,
    "statement_date" DATE NOT NULL,
    "statement_balance" DECIMAL(19,4) NOT NULL,
    "book_balance" DECIMAL(19,4),
    "status" TEXT NOT NULL DEFAULT 'draft',
    "completed_at" TIMESTAMPTZ,
    "completed_by" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_statement_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "bank_account_id" UUID NOT NULL,
    "line_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "reference" TEXT,
    "line_hash" TEXT NOT NULL,
    "matched_journal_line_id" UUID,
    "matched_at" TIMESTAMPTZ,
    "matched_by" UUID,
    "reconciliation_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gl_account_categories_company_id_code_key" ON "gl_account_categories"("company_id", "code");

-- CreateIndex
CREATE INDEX "gl_accounts_parent_id_idx" ON "gl_accounts"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "gl_accounts_company_id_code_key" ON "gl_accounts"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_years_company_id_name_key" ON "fiscal_years"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_years_company_id_start_date_key" ON "fiscal_years"("company_id", "start_date");

-- CreateIndex
CREATE INDEX "fiscal_periods_company_id_start_date_idx" ON "fiscal_periods"("company_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_periods_fiscal_year_id_number_key" ON "fiscal_periods"("fiscal_year_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reverses_id_key" ON "journal_entries"("reverses_id");

-- CreateIndex
CREATE INDEX "journal_entries_company_id_entry_date_idx" ON "journal_entries"("company_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_period_id_idx" ON "journal_entries"("period_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_entry_no_key" ON "journal_entries"("company_id", "entry_no");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_account_id_idx" ON "journal_lines"("company_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_lines_entry_id_line_no_key" ON "journal_lines"("entry_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "posting_rules_company_id_event_type_version_key" ON "posting_rules"("company_id", "event_type", "version");

-- CreateIndex
CREATE INDEX "posting_failures_company_id_status_idx" ON "posting_failures"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "posting_failures_company_id_event_id_key" ON "posting_failures"("company_id", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_bank_accounts_gl_account_id_key" ON "fin_bank_accounts"("gl_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_bank_accounts_company_id_account_number_hash_key" ON "fin_bank_accounts"("company_id", "account_number_hash");

-- CreateIndex
CREATE UNIQUE INDEX "fin_tax_codes_company_id_code_effective_from_key" ON "fin_tax_codes"("company_id", "code", "effective_from");

-- CreateIndex
CREATE INDEX "fin_subledger_docs_company_id_ledger_party_id_status_idx" ON "fin_subledger_docs"("company_id", "ledger", "party_id", "status");

-- CreateIndex
CREATE INDEX "fin_subledger_docs_company_id_ledger_due_date_idx" ON "fin_subledger_docs"("company_id", "ledger", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "fin_subledger_docs_company_id_ledger_party_id_doc_no_key" ON "fin_subledger_docs"("company_id", "ledger", "party_id", "doc_no");

-- CreateIndex
CREATE INDEX "fin_payments_company_id_direction_party_id_idx" ON "fin_payments"("company_id", "direction", "party_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_payments_company_id_direction_payment_no_key" ON "fin_payments"("company_id", "direction", "payment_no");

-- CreateIndex
CREATE INDEX "fin_allocations_to_doc_id_idx" ON "fin_allocations"("to_doc_id");

-- CreateIndex
CREATE INDEX "fin_allocations_payment_id_idx" ON "fin_allocations"("payment_id");

-- CreateIndex
CREATE INDEX "fin_reconciliations_bank_account_id_status_idx" ON "fin_reconciliations"("bank_account_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fin_statement_lines_matched_journal_line_id_key" ON "fin_statement_lines"("matched_journal_line_id");

-- CreateIndex
CREATE INDEX "fin_statement_lines_bank_account_id_line_date_idx" ON "fin_statement_lines"("bank_account_id", "line_date");

-- CreateIndex
CREATE UNIQUE INDEX "fin_statement_lines_bank_account_id_line_hash_key" ON "fin_statement_lines"("bank_account_id", "line_hash");

-- AddForeignKey
ALTER TABLE "gl_account_categories" ADD CONSTRAINT "gl_account_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_accounts" ADD CONSTRAINT "gl_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_accounts" ADD CONSTRAINT "gl_accounts_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "gl_account_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_accounts" ADD CONSTRAINT "gl_accounts_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "gl_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_years" ADD CONSTRAINT "fiscal_years_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "fiscal_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "gl_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posting_rules" ADD CONSTRAINT "posting_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posting_failures" ADD CONSTRAINT "posting_failures_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_bank_accounts" ADD CONSTRAINT "fin_bank_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_bank_accounts" ADD CONSTRAINT "fin_bank_accounts_gl_account_id_fkey" FOREIGN KEY ("gl_account_id") REFERENCES "gl_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_tax_codes" ADD CONSTRAINT "fin_tax_codes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_subledger_docs" ADD CONSTRAINT "fin_subledger_docs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_subledger_docs" ADD CONSTRAINT "fin_subledger_docs_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_payments" ADD CONSTRAINT "fin_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_payments" ADD CONSTRAINT "fin_payments_cash_account_id_fkey" FOREIGN KEY ("cash_account_id") REFERENCES "gl_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_payments" ADD CONSTRAINT "fin_payments_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_allocations" ADD CONSTRAINT "fin_allocations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_allocations" ADD CONSTRAINT "fin_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "fin_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_allocations" ADD CONSTRAINT "fin_allocations_from_doc_id_fkey" FOREIGN KEY ("from_doc_id") REFERENCES "fin_subledger_docs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_allocations" ADD CONSTRAINT "fin_allocations_to_doc_id_fkey" FOREIGN KEY ("to_doc_id") REFERENCES "fin_subledger_docs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_reconciliations" ADD CONSTRAINT "fin_reconciliations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_reconciliations" ADD CONSTRAINT "fin_reconciliations_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "fin_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_statement_lines" ADD CONSTRAINT "fin_statement_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_statement_lines" ADD CONSTRAINT "fin_statement_lines_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "fin_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_statement_lines" ADD CONSTRAINT "fin_statement_lines_matched_journal_line_id_fkey" FOREIGN KEY ("matched_journal_line_id") REFERENCES "journal_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_statement_lines" ADD CONSTRAINT "fin_statement_lines_reconciliation_id_fkey" FOREIGN KEY ("reconciliation_id") REFERENCES "fin_reconciliations"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================ integrity rules (hand-written) ============================


-- ============================ integrity rules (hand-written) ============================

-- ---- chart of accounts ----
ALTER TABLE gl_account_categories ADD CONSTRAINT gl_account_categories_section_valid
  CHECK (cash_flow_section IS NULL OR cash_flow_section IN ('operating', 'investing', 'financing'));
ALTER TABLE gl_accounts ADD CONSTRAINT gl_accounts_type_valid CHECK (type IN ('asset', 'liability', 'equity', 'revenue', 'expense'));
ALTER TABLE gl_accounts ADD CONSTRAINT gl_accounts_normal_balance_valid CHECK (normal_balance IN ('debit', 'credit'));
ALTER TABLE gl_accounts ADD CONSTRAINT gl_accounts_code_not_blank CHECK (btrim(code) <> '' AND btrim(name) <> '');
ALTER TABLE gl_accounts ADD CONSTRAINT gl_accounts_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id);
ALTER TABLE gl_accounts ADD CONSTRAINT gl_accounts_cash_valid CHECK (NOT is_cash OR (type = 'asset' AND is_postable));

-- ---- fiscal calendar: years and periods never overlap inside a company ----
ALTER TABLE fiscal_years ADD CONSTRAINT fiscal_years_dates_valid CHECK (end_date > start_date);
ALTER TABLE fiscal_years ADD CONSTRAINT fiscal_years_no_overlap
  EXCLUDE USING gist (company_id WITH =, daterange(start_date, end_date, '[]') WITH &&);
ALTER TABLE fiscal_periods ADD CONSTRAINT fiscal_periods_dates_valid CHECK (end_date >= start_date);
ALTER TABLE fiscal_periods ADD CONSTRAINT fiscal_periods_status_valid CHECK (status IN ('open', 'closed'));
ALTER TABLE fiscal_periods ADD CONSTRAINT fiscal_periods_closed_valid CHECK ((status = 'closed') = (closed_at IS NOT NULL));
ALTER TABLE fiscal_periods ADD CONSTRAINT fiscal_periods_no_overlap
  EXCLUDE USING gist (company_id WITH =, daterange(start_date, end_date, '[]') WITH &&);

-- ---- journals ----
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_status_valid CHECK (status IN ('draft', 'posted', 'reversed'));
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_posted_valid
  CHECK (status = 'draft' OR (entry_no IS NOT NULL AND posted_at IS NOT NULL));
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_valid CHECK ((source_type IS NULL) = (source_id IS NULL));
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_reversal_valid CHECK (reverses_id IS NULL OR reverses_id <> id);
-- One entry per source document (an integration event is posted at most once); reversals share the source of nothing.
CREATE UNIQUE INDEX journal_entries_source_once ON journal_entries (company_id, source_type, source_id)
  WHERE source_type IS NOT NULL AND reverses_id IS NULL;

-- A line is one-sided (exactly one of debit/credit is positive) and never negative.
ALTER TABLE journal_lines ADD CONSTRAINT journal_lines_one_sided
  CHECK (debit >= 0 AND credit >= 0 AND ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)));

-- ---- posting rules, failures, tax, bank ----
ALTER TABLE posting_rules ADD CONSTRAINT posting_rules_version_valid CHECK (version >= 1);
ALTER TABLE posting_rules ADD CONSTRAINT posting_rules_mapping_object CHECK (jsonb_typeof(mapping) = 'object');
CREATE UNIQUE INDEX posting_rules_one_active ON posting_rules (company_id, event_type) WHERE is_active;
ALTER TABLE posting_failures ADD CONSTRAINT posting_failures_status_valid CHECK (status IN ('open', 'resolved'));
ALTER TABLE fin_tax_codes ADD CONSTRAINT fin_tax_codes_rate_valid CHECK (rate >= 0 AND rate <= 100);
ALTER TABLE fin_tax_codes ADD CONSTRAINT fin_tax_codes_dates_valid CHECK (effective_to IS NULL OR effective_to >= effective_from);
-- Versions of one tax code never overlap in time, so "the rate on date X" is always unambiguous.
ALTER TABLE fin_tax_codes ADD CONSTRAINT fin_tax_codes_no_overlap
  EXCLUDE USING gist (company_id WITH =, code WITH =, daterange(effective_from, effective_to, '[]') WITH &&);
ALTER TABLE fin_bank_accounts ADD CONSTRAINT fin_bank_accounts_currency_valid CHECK (currency = upper(currency));

-- ---- Row level security ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gl_account_categories', 'gl_accounts', 'fiscal_years', 'fiscal_periods', 'journal_entries', 'journal_lines',
                           'posting_rules', 'posting_failures', 'fin_bank_accounts', 'fin_tax_codes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- ---- Journal entries: drafts are editable, posted entries are immutable ----
-- Allowed: draft -> draft/posted (any edit), posted -> reversed (status and reversed_by_id only), deleting a draft.
-- Everything else raises JOURNAL_IMMUTABLE. Posting into a closed period raises PERIOD_CLOSED (the period row is locked
-- FOR SHARE, so a concurrent close, which takes FOR UPDATE, waits for in-flight postings and later postings see "closed").
CREATE FUNCTION journal_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'JOURNAL_IMMUTABLE: posted journal entries cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'draft' THEN
      IF NEW.status NOT IN ('draft', 'posted') THEN
        RAISE EXCEPTION 'JOURNAL_IMMUTABLE: a draft can only be posted' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
    ELSIF OLD.status = 'posted' AND NEW.status = 'reversed' THEN
      IF (NEW.id, NEW.company_id, NEW.entry_no, NEW.entry_date, NEW.period_id, NEW.source_type, NEW.source_id, NEW.reverses_id,
          NEW.description, NEW.posted_at, NEW.posted_by, NEW.created_by, NEW.created_at)
         IS DISTINCT FROM
         (OLD.id, OLD.company_id, OLD.entry_no, OLD.entry_date, OLD.period_id, OLD.source_type, OLD.source_id, OLD.reverses_id,
          OLD.description, OLD.posted_at, OLD.posted_by, OLD.created_by, OLD.created_at) THEN
        RAISE EXCEPTION 'JOURNAL_IMMUTABLE: a posted entry can only be marked reversed' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
      RETURN NEW;
    ELSE
      RAISE EXCEPTION 'JOURNAL_IMMUTABLE: posted journal entries cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;

  IF NEW.status = 'posted' THEN
    SELECT company_id, status, start_date, end_date INTO p FROM fiscal_periods WHERE id = NEW.period_id FOR SHARE;
    IF NOT FOUND OR p.company_id <> NEW.company_id THEN
      RAISE EXCEPTION 'PERIOD_NOT_FOUND: no fiscal period for this entry' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF p.status <> 'open' THEN
      RAISE EXCEPTION 'PERIOD_CLOSED: the fiscal period is closed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.entry_date < p.start_date OR NEW.entry_date > p.end_date THEN
      RAISE EXCEPTION 'DATE_OUTSIDE_PERIOD: the entry date is outside its fiscal period' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF NEW.status <> 'draft' THEN
    RAISE EXCEPTION 'JOURNAL_IMMUTABLE: an entry starts as a draft or is posted directly' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER journal_entries_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entries_guard();

-- ---- Journal lines: only editable while the entry is a draft; the account must be a postable account of the same company ----
CREATE FUNCTION journal_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e record; a record;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO e FROM journal_entries WHERE id = OLD.entry_id;
    IF FOUND AND e.status <> 'draft' THEN
      RAISE EXCEPTION 'JOURNAL_IMMUTABLE: lines of a posted entry cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  SELECT company_id, status INTO e FROM journal_entries WHERE id = NEW.entry_id;
  IF NOT FOUND OR e.status <> 'draft' THEN
    RAISE EXCEPTION 'JOURNAL_IMMUTABLE: lines can only be added to a draft entry' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF e.company_id <> NEW.company_id THEN
    RAISE EXCEPTION 'JOURNAL_COMPANY_MISMATCH: line and entry belong to different companies' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT company_id, is_postable INTO a FROM gl_accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR a.company_id <> NEW.company_id THEN
    RAISE EXCEPTION 'ACCOUNT_INVALID: unknown account' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NOT a.is_postable THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_POSTABLE: header accounts cannot be posted to' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER journal_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION journal_lines_guard();

-- ---- The books always balance: checked at COMMIT (deferred) for every entry that is posted ----
CREATE FUNCTION journal_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d numeric; c numeric; n integer;
BEGIN
  IF NEW.status <> 'posted' THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*) INTO d, c, n FROM journal_lines WHERE entry_id = NEW.id;
  IF n < 2 OR d <> c OR d = 0 THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED: debits % and credits % differ or the entry has fewer than two lines', d, c
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER journal_entries_balanced AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_entry_balanced();

-- ---- Posting rules are versioned: only activation state may change, never the mapping; never deleted ----
CREATE FUNCTION posting_rules_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'posting_rules are versioned history and cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.id, NEW.company_id, NEW.event_type, NEW.version, NEW.name, NEW.mapping, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.company_id, OLD.event_type, OLD.version, OLD.name, OLD.mapping, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a posting rule version cannot be edited; create a new version' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER posting_rules_immutable BEFORE UPDATE OR DELETE ON posting_rules
  FOR EACH ROW EXECUTE FUNCTION posting_rules_immutable();

-- ---- Grants: nothing in the ledger can be truncated; calendar and rule history cannot be deleted ----
REVOKE TRUNCATE ON journal_entries, journal_lines FROM erp_app;
REVOKE DELETE, TRUNCATE ON fiscal_years, fiscal_periods, posting_rules FROM erp_app;

-- ============================ sub-ledgers, payments, bank reconciliation ============================

ALTER TABLE fin_subledger_docs ADD CONSTRAINT fin_subledger_docs_kind_valid
  CHECK ((ledger = 'ar' AND kind IN ('invoice', 'credit_note')) OR (ledger = 'ap' AND kind IN ('bill', 'debit_note')));
ALTER TABLE fin_subledger_docs ADD CONSTRAINT fin_subledger_docs_amount_valid CHECK (amount > 0 AND allocated >= 0 AND allocated <= amount);
ALTER TABLE fin_subledger_docs ADD CONSTRAINT fin_subledger_docs_status_valid CHECK (
  (status = 'void' AND allocated = 0 AND voided_at IS NOT NULL)
  OR (status = CASE WHEN allocated = 0 THEN 'open' WHEN allocated < amount THEN 'partial' ELSE 'settled' END AND voided_at IS NULL));
ALTER TABLE fin_subledger_docs ADD CONSTRAINT fin_subledger_docs_dates_valid CHECK (due_date >= doc_date);
ALTER TABLE fin_subledger_docs ADD CONSTRAINT fin_subledger_docs_source_valid CHECK ((source_type IS NULL) = (source_id IS NULL));
CREATE UNIQUE INDEX fin_subledger_docs_source_once ON fin_subledger_docs (company_id, source_type, source_id) WHERE source_type IS NOT NULL;

ALTER TABLE fin_payments ADD CONSTRAINT fin_payments_direction_valid CHECK (direction IN ('receipt', 'payment'));
ALTER TABLE fin_payments ADD CONSTRAINT fin_payments_amount_valid CHECK (amount > 0 AND allocated >= 0 AND allocated <= amount);
ALTER TABLE fin_payments ADD CONSTRAINT fin_payments_status_valid CHECK (
  (status = 'posted' AND voided_at IS NULL) OR (status = 'void' AND allocated = 0 AND voided_at IS NOT NULL));
ALTER TABLE fin_payments ADD CONSTRAINT fin_payments_source_valid CHECK ((source_type IS NULL) = (source_id IS NULL));
CREATE UNIQUE INDEX fin_payments_source_once ON fin_payments (company_id, source_type, source_id) WHERE source_type IS NOT NULL;

ALTER TABLE fin_allocations ADD CONSTRAINT fin_allocations_amount_valid CHECK (amount > 0);
ALTER TABLE fin_allocations ADD CONSTRAINT fin_allocations_one_source CHECK ((payment_id IS NULL) <> (from_doc_id IS NULL));

ALTER TABLE fin_reconciliations ADD CONSTRAINT fin_reconciliations_status_valid CHECK (
  (status = 'draft' AND completed_at IS NULL) OR (status = 'completed' AND completed_at IS NOT NULL AND book_balance IS NOT NULL));
CREATE UNIQUE INDEX fin_reconciliations_one_draft ON fin_reconciliations (bank_account_id) WHERE status = 'draft';
ALTER TABLE fin_statement_lines ADD CONSTRAINT fin_statement_lines_amount_valid CHECK (amount <> 0);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fin_subledger_docs', 'fin_payments', 'fin_allocations', 'fin_reconciliations', 'fin_statement_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''app.company_id'', true), '''')::uuid)',
      t);
  END LOOP;
END $$;

-- Allocations are append-only: a wrong allocation is corrected by voiding the document or payment, never by editing history.
CREATE FUNCTION fin_allocations_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'fin_allocations is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER fin_allocations_no_change BEFORE UPDATE OR DELETE ON fin_allocations
  FOR EACH ROW EXECUTE FUNCTION fin_allocations_immutable();

-- A completed reconciliation, and the statement lines it covers, are frozen.
CREATE FUNCTION fin_reconciliations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'completed' THEN
    RAISE EXCEPTION 'RECONCILIATION_COMPLETED: a completed reconciliation cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fin_reconciliations_guard BEFORE UPDATE OR DELETE ON fin_reconciliations
  FOR EACH ROW EXECUTE FUNCTION fin_reconciliations_guard();

CREATE FUNCTION fin_statement_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF OLD.reconciliation_id IS NOT NULL THEN
    SELECT status INTO r FROM fin_reconciliations WHERE id = OLD.reconciliation_id;
    IF FOUND AND r.status = 'completed' THEN
      RAISE EXCEPTION 'RECONCILIATION_COMPLETED: statement lines of a completed reconciliation cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fin_statement_lines_guard BEFORE UPDATE OR DELETE ON fin_statement_lines
  FOR EACH ROW EXECUTE FUNCTION fin_statement_lines_guard();

REVOKE UPDATE, DELETE, TRUNCATE ON fin_allocations FROM erp_app;
REVOKE DELETE, TRUNCATE ON fin_subledger_docs, fin_payments, fin_reconciliations, fin_statement_lines FROM erp_app;
