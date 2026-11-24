#!/bin/sh
# Creates (or reuses) a private test database for ONE parallel agent/worktree and applies every migration to it.
#   usage: sh scripts/agent-db.sh <name>        e.g.  sh scripts/agent-db.sh attendance
# Then run that worktree's tests with:   TEST_DB=erp_test_<name>   (see apps/api/test/setup-env.ts)
# Requires apps/api/.env (copy it from the main checkout) and the shared Postgres container from docker compose.
# It talks to the container with `docker exec` on purpose: running `docker compose` from a worktree would try to
# start a second stack.
set -e
[ -n "$1" ] || { echo "usage: sh scripts/agent-db.sh <name>"; exit 2; }
NAME="erp_test_$1"
CONTAINER="${PG_CONTAINER:-erp-platform-postgres-1}"
ENV_FILE="$(dirname "$0")/../apps/api/.env"
[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE (copy apps/api/.env from the main checkout)"; exit 2; }

docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U erp_migrator -d postgres <<SQL
SELECT 'CREATE DATABASE $NAME OWNER erp_migrator'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$NAME')\gexec
GRANT CONNECT ON DATABASE $NAME TO erp_app;
SQL
docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U erp_migrator -d "$NAME" <<SQL
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;
GRANT USAGE ON SCHEMA public TO erp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO erp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO erp_app;
SQL

# apply all migrations to that database (the migrator URL from .env with the database name swapped)
MIGRATOR_URL=$(grep '^DATABASE_MIGRATOR_URL=' "$ENV_FILE" | cut -d= -f2- | sed "s#/[^/]*\$#/$NAME#")
cd "$(dirname "$0")/../apps/api"
# call the binary directly: `pnpm exec` in a junctioned worktree tries to reinstall node_modules
DATABASE_MIGRATOR_URL="$MIGRATOR_URL" ./node_modules/.bin/prisma migrate deploy
echo "database $NAME ready; run tests with TEST_DB=$NAME"
