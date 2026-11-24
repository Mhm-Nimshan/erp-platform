#!/bin/sh
# Creates the isolated test database `erp_test` next to `erp` (dev) in the compose Postgres, so test suites
# (which delete rows) never touch development data. Run from the repo root; then migrate it:
#   DATABASE_MIGRATOR_URL=postgresql://erp_migrator:<pw>@localhost:5433/erp_test pnpm --filter @erp/api prisma:migrate
set -e
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U erp_migrator -d postgres <<'SQL'
SELECT 'CREATE DATABASE erp_test OWNER erp_migrator'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'erp_test')\gexec
GRANT CONNECT ON DATABASE erp_test TO erp_app;
SQL
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U erp_migrator -d erp_test <<'SQL'
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;
GRANT USAGE ON SCHEMA public TO erp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO erp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO erp_app;
SQL
echo "erp_test ready"
