-- Row level security for tenant tables (see docs/architecture.md section 5).
-- Applied AFTER the init migration creates the tables. Owner = erp_migrator; runtime role erp_app is not the owner,
-- and FORCE makes RLS apply even to the owner role if it ever connects at runtime.
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;

-- Fail closed: if app.company_id is unset, current_setting(..., true) returns NULL/'' and no rows match.
CREATE POLICY tenant_isolation ON branches
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
