#!/bin/sh
# Creates the isolated test database `erp_test` next to `erp` (dev) in the compose MySQL, so test suites
# (which delete rows) never touch development data. (A fresh compose volume already has it: see
# infrastructure/docker/mysql-init.sh.) Run from the repo root; then migrate it:
#   DATABASE_MIGRATOR_URL=mysql://erp:<pw>@localhost:3307/erp_test pnpm --filter @erp/api prisma:migrate
set -e
docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD"' <<'SQL'
CREATE DATABASE IF NOT EXISTS erp_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON erp_test.* TO 'erp'@'%';
FLUSH PRIVILEGES;
SQL
echo "erp_test ready"
