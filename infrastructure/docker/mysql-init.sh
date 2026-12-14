#!/bin/sh
# Runs once when the MySQL data volume is first created. The image already creates database `erp` and user `erp`
# (MYSQL_DATABASE / MYSQL_USER / MYSQL_PASSWORD); this adds the isolated test database used by the e2e suites,
# which delete rows and so must never share a database with development data.
set -e
mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS erp_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON erp_test.* TO '${MYSQL_USER}'@'%';
FLUSH PRIVILEGES;
SQL
