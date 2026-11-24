import os from 'node:os';
import path from 'node:path';

// Point tests at an isolated database so suites that delete rows never touch dev data.
// Default `erp_test`; parallel agents/worktrees set TEST_DB=erp_test_<name> (see scripts/agent-db.sh) so concurrent
// test runs cannot interfere. (CI already names its database erp_test, in which case nothing changes.)
const testDb = process.env.TEST_DB ?? 'erp_test';
for (const key of ['DATABASE_URL', 'DATABASE_MIGRATOR_URL']) {
  const v = process.env[key];
  if (v) process.env[key] = v.replace(/\/erp(\?|$)/, `/${testDb}$1`);
}
process.env.LOG_LEVEL = 'silent';
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 42).toString('base64'); // fixed test key; real keys come from the environment
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_DIR = path.join(os.tmpdir(), `erp-test-storage-${testDb}`);
process.env.MAX_UPLOAD_MB = '1'; // small cap so size-limit tests stay cheap
process.env.WORKERS_ENABLED = 'false'; // tests drive the dispatcher/escalation directly for determinism
