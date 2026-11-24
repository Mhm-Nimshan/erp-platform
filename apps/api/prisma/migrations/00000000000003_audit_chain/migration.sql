-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "seq" INTEGER;

-- CreateTable
CREATE TABLE "audit_chain_heads" (
    "company_id" UUID NOT NULL,
    "last_seq" INTEGER NOT NULL DEFAULT 0,
    "last_hash" TEXT,

    CONSTRAINT "audit_chain_heads_pkey" PRIMARY KEY ("company_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "audit_logs_company_id_seq_key" ON "audit_logs"("company_id", "seq");


-- Tenant isolation for the chain head. (seq/prev_hash/hash columns on audit_logs inherit the append-only rules.)
ALTER TABLE audit_chain_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_chain_heads FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_head_tenant ON audit_chain_heads
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
