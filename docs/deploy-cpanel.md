# Hosting the ERP on cPanel (with GitHub Actions CI/CD)

Written for: the person who owns the cPanel account and the GitHub repository and will set the deployment up once. You need to be comfortable copying commands into a terminal; no server administration is assumed.

## 0. How it fits together

```
Browser ──https──> erp.example.com   (cPanel Node.js app "erp-web": Next.js)
                        │  /api/v1/*  is proxied by Next.js to
                        ▼
                   api.example.com   (cPanel Node.js app "erp-api": NestJS)
                        │  127.0.0.1:3306
                        ▼
                   MySQL 8 / MariaDB 10.6+  (cPanel database)
```

GitHub Actions does everything after the one-time setup: every merge to `main` runs the tests, builds the two apps, uploads them over SSH, applies database migrations and restarts the apps.

```
push to main → CI (lint, typecheck, tests on MySQL 8 AND MariaDB 10.11, build)
            → Deploy (build release → migrate DB → upload (rsync or tar over SSH) → swap folders → restart → health check)
```

### What your hosting plan must provide

| Requirement | How to check | If missing |
|---|---|---|
| **Setup Node.js App** in cPanel (CloudLinux Node.js Selector / Passenger) with **Node 22** | cPanel → Software → *Setup Node.js App* → Create Application → Node.js version list | Ask the host to enable Node 22 (the code needs 22+). Without Node hosting the app cannot run on cPanel at all; use a VPS (`docker-compose.yml`). |
| **SSH access** | cPanel → Security → *SSH Access* | Ask the host to enable it. Without SSH see §11. |
| **MySQL 8 or MariaDB 10.6+** | cPanel → Databases → MySQL Databases; phpMyAdmin shows the version | MySQL 5.7 and MariaDB before 10.6 are too old (the schema relies on enforced CHECK constraints, `SKIP LOCKED` and `REGEXP_REPLACE`). |
| `rsync` on the server (optional) | `ssh you@host rsync --version` | Not required: without it the workflow streams a `tar` archive over SSH instead. |
| Linux x86-64 server | `uname -m` over SSH prints `x86_64` | The release is built on GitHub's Linux x64 runners, so other CPU types are not supported by the workflow. Keep native addons out of the API: the runner's prebuilt binaries need a recent glibc (2.34+) that many shared hosts lack (password hashing therefore uses WebAssembly, `hash-wasm`). |
| Enough memory | The apps need roughly 300 to 500 MB each while running. | Shared plans with a 512 MB / 1 GB limit may kill them (503 or restarts). Choose a plan with more, or a VPS. |

You also need two (sub)domains, for example `erp.example.com` (web) and `api.example.com` (API), both with HTTPS.

> **Two things that behave differently from a normal server**
> 1. Redis is not available, so the background schedulers (outbox delivery, workflow escalations, scheduled reports) run **inside the API process**. They only run while the API process is alive; §9 adds a cron job that keeps it alive.
> 2. MySQL cannot enforce tenant isolation in the database (PostgreSQL row level security was used before). Isolation is now enforced in the application layer and tested. Read [mysql-migration.md](mysql-migration.md) before putting several companies' data on one installation.

---

## 1. Create the two domains and HTTPS

1. cPanel → Domains → *Create A New Domain* (or Subdomains): `erp.example.com` and `api.example.com`. The document root does not matter; Passenger takes over.
2. cPanel → Security → *SSL/TLS Status* → *Run AutoSSL* and wait until both show a valid certificate. The login cookies are `Secure`, so the site will not work without HTTPS.

## 2. Create the database

1. cPanel → Databases → *MySQL® Database Wizard*.
2. Database name: `erp` (cPanel prefixes it, e.g. `cpuser_erp`). Write the full name down.
3. User: `erp` (becomes `cpuser_erp`). Use a **generated password of letters and digits only**: symbols such as `@ : / # %` must be percent-encoded inside the connection URL.
4. Privileges: tick **ALL PRIVILEGES**. The migrations need CREATE, ALTER, INDEX, REFERENCES and **TRIGGER**.
5. Open phpMyAdmin → your database → *Operations* → set *Collation* to `utf8mb4_unicode_ci` and click *Go*. Do this **before the first deploy**, because tables are created with the database default. (Any case-insensitive `utf8mb4_*_ci` collation works; `latin1` does not.)

Your connection URL is then:

```
mysql://cpuser_erp:THE_PASSWORD@127.0.0.1:3306/cpuser_erp
```

> Triggers on shared hosting: if the first deploy fails with *"You do not have the SUPER privilege and binary logging is enabled"* (error 1419), see §10.

## 3. Create an SSH key for GitHub Actions

On **your own computer** (Git Bash on Windows, or any terminal):

```bash
ssh-keygen -t ed25519 -f erp-deploy -C "github-actions-erp" -N ""
```

This creates `erp-deploy` (private, goes to GitHub) and `erp-deploy.pub` (public, goes to cPanel).

1. cPanel → Security → *SSH Access* → *Manage SSH Keys* → *Import Key*. Paste the **public** key into the "Public Key" box (leave the private box empty; the name can be `erp-deploy`) and import it.
2. Back in the key list, click *Manage* next to `erp-deploy` → **Authorize**.
3. Note the SSH port. It is 22 on many hosts but often a custom port (shown on the SSH Access page or in the host's welcome email).
4. Test from your computer (replace the values):

   ```bash
   ssh -i erp-deploy -p 22 cpuser@yourserver.example.com "echo ok && rsync --version | head -1 && echo \$HOME"
   ```

   Note the home directory it prints (for example `/home/cpuser`), you need it in §5.
5. If you plan to use the default `MIGRATION_MODE=tunnel`, also test that port forwarding is allowed:

   ```bash
   ssh -i erp-deploy -p 22 -N -L 3307:127.0.0.1:3306 cpuser@yourserver.example.com
   ```

   It should sit there silently (press Ctrl+C). If it prints *"administratively prohibited"* use `MIGRATION_MODE=server` (§5).
6. Get the server's host key for GitHub (pins the server so nobody can impersonate it):

   ```bash
   ssh-keyscan -p 22 -t ed25519 yourserver.example.com
   ```

   Keep this output; it is the `SSH_KNOWN_HOSTS` secret. Use your real port after `-p`.

## 4. Create the two Node.js applications in cPanel

cPanel → Software → *Setup Node.js App* → *Create Application*, twice:

| | API | Web |
|---|---|---|
| Node.js version | 22 | 22 |
| Application mode | Production | Production |
| Application root | `erp-api` | `erp-web` |
| Application URL | `api.example.com` | `erp.example.com` |
| Application startup file | `app.js` | `app.js` |

Do **not** press *Run NPM Install*; the release already contains its `node_modules`. If cPanel asks for a package.json, ignore it. Each application also shows an *"Enter to the virtual environment"* command such as `source /home/cpuser/nodevenv/erp-api/22/bin/activate && cd /home/cpuser/erp-api`; copy it, you may need it in §5.

### 4.1 Production settings for the API

The API reads its settings from a `.env` file next to `app.js`. This file survives deployments (only the `app/` folder inside is replaced).

1. On your computer copy `deploy/cpanel/api.env.example` and fill it in. Generate the secrets with:

   ```bash
   openssl rand -base64 48    # JWT_ACCESS_SECRET
   openssl rand -base64 32    # ENCRYPTION_KEY (exactly 32 bytes)
   ```

   Back up `ENCRYPTION_KEY` somewhere safe: employee national IDs and other sensitive fields are encrypted with it and cannot be recovered without it.
2. Upload it as `/home/cpuser/erp-api/.env` (cPanel → File Manager → `erp-api` → Upload; enable *Show hidden files* to see it) and set permissions to `600`.
3. Create the upload folder, outside the application folders: File Manager → new folder `/home/cpuser/erp-storage`, then put that path in `STORAGE_DIR`.
4. Create the mail account used for outgoing mail (cPanel → Email Accounts) and put its host/user/password in the `SMTP_*` lines. Keep `EMAIL_TRANSPORT=smtp`.

The web application needs no settings file: the API address is built into it during the GitHub build (`API_URL`).

## 5. GitHub secrets and variables

Repository → Settings → *Environments* → *New environment* → name it **`production`** (tick *Required reviewers* if you want a manual approval before each deploy).

Inside the `production` environment add:

**Secrets**

| Name | Value |
|---|---|
| `SSH_HOST` | server host name, e.g. `yourserver.example.com` |
| `SSH_PORT` | only if not 22 |
| `SSH_USER` | your cPanel username, e.g. `cpuser` |
| `SSH_PRIVATE_KEY` | the full contents of the file `erp-deploy` (including the `BEGIN`/`END` lines) |
| `SSH_KNOWN_HOSTS` | the output of `ssh-keyscan` from §3 |
| `DEPLOY_DATABASE_URL` | `mysql://cpuser_erp:THE_PASSWORD@127.0.0.1:3307/cpuser_erp` (note port **3307**: it is the local end of the SSH tunnel). Needed for `MIGRATION_MODE=tunnel`. |

**Variables**

| Name | Value |
|---|---|
| `API_URL` | `https://api.example.com` (no trailing slash) |
| `CPANEL_API_DIR` | `/home/cpuser/erp-api` |
| `CPANEL_WEB_DIR` | `/home/cpuser/erp-web` |
| `MIGRATION_MODE` | `tunnel` (default), `server` or `skip` |
| `CPANEL_NODE_ACTIVATE` | only for `server`: the activation command from §4, e.g. `source /home/cpuser/nodevenv/erp-api/22/bin/activate` |

`MIGRATION_MODE` options:

* **tunnel**: the GitHub runner opens an SSH tunnel to the server's MySQL and runs `prisma migrate deploy` itself. Most reliable; needs SSH port forwarding.
* **server**: the migrations run on the cPanel server (`npx prisma migrate deploy` inside the Node.js virtual environment, reading `/home/cpuser/erp-api/.env`). Use when forwarding is blocked. The server needs outbound internet to download the Prisma CLI.
* **skip**: no automatic migrations; apply them yourself (§11).

Also enable branch protection on `main` (Settings → Branches → require the `verify` checks to pass) so only tested code can reach the deploy workflow.

## 6. First deployment

1. Merge to `main`, or open *Actions → Deploy to cPanel → Run workflow*. (The deploy workflow only triggers after **CI** succeeds on `main`; it must exist on the default branch.)
2. Watch the run. It performs: *Check configuration → Build release → Configure SSH → Migrate database → Upload → Activate → Health check*.
3. When it is green, open `https://api.example.com/api/v1/health/ready`. You should see `{"success":true,...,"data":{"status":"ready"}}`.
4. Create the first company and administrator. On your computer, with the repository checked out and `pnpm install` done:

   ```bash
   # terminal 1: the tunnel (leave it running)
   ssh -i erp-deploy -p 22 -N -L 3307:127.0.0.1:3306 cpuser@yourserver.example.com

   # terminal 2:
   cd erp-platform
   export DATABASE_URL="mysql://cpuser_erp:THE_PASSWORD@127.0.0.1:3307/cpuser_erp"
   export BOOTSTRAP_COMPANY="My Company (Pvt) Ltd" BOOTSTRAP_ADMIN_EMAIL="you@example.com" BOOTSTRAP_ADMIN_NAME="Your Name"
   pnpm --filter @erp/api exec prisma generate
   pnpm --filter @erp/api bootstrap
   ```

   It prints the administrator's password **once**. (Do not use `pnpm seed`: it creates demo users and refuses to run in production.) Re-running `bootstrap` is safe; the deploy workflow already runs it without the company variables to keep roles and permissions current.

   This user is a Company Admin. To make an existing user Super Admin of every company (needed to edit system roles and individual users' permissions), run `BOOTSTRAP_SUPER_ADMIN_EMAIL="you@example.com" pnpm --filter @erp/api bootstrap` once.
5. Open `https://erp.example.com` and sign in.

## 7. Day-to-day: how a change reaches production

1. Work on a branch, open a pull request. CI runs on every PR.
2. Merge to `main`. CI runs again; when it passes, *Deploy to cPanel* starts automatically (and waits for approval if you required reviewers).
3. To deploy only one part, run the workflow manually and choose `api` or `web`.

What the deploy does on the server, so you can reason about failures:

* `app-next/` receives the new version, then `app/` is renamed `app-prev/` and `app-next/` becomes `app/` (a few milliseconds), then `tmp/restart.txt` is touched so Passenger restarts the app.
* The previous version stays in `app-prev/` for rollback.

### Rollback

```bash
ssh -i erp-deploy cpuser@yourserver.example.com
cd ~/erp-api && rm -rf app-bad && mv app app-bad && mv app-prev app && touch tmp/restart.txt   # same for ~/erp-web
```

Migrations are forward-only. If a release changed the database in a way the old code cannot use, restore the database from the backup taken before the deploy (§9) as well.

## 8. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Workflow stops at *Check configuration* | A secret or variable from §5 is missing; the log names it. |
| `Host key verification failed` | `SSH_KNOWN_HOSTS` does not match the host/port. Re-run `ssh-keyscan -p PORT host`. |
| `Permission denied (publickey)` | The key was imported but not **Authorized** (§3.2), or `SSH_USER` is wrong. |
| Tunnel step: `administratively prohibited` / `connection refused` | Port forwarding blocked: set `MIGRATION_MODE=server`. |
| Migration error 1419 (`SUPER privilege and binary logging`) | §10. |
| Migration error 1142 / 1044 (`command denied`, `TRIGGER`) | The database user lacks privileges: grant **ALL PRIVILEGES** on that database. |
| Migration `P3009` (failed migration) on a brand-new database | Drop all tables in phpMyAdmin (database *Operations* → or select all tables → Drop) and deploy again. |
| Site shows *Incomplete response / Passenger error page* | cPanel → Setup Node.js App → the app → *Open log*, or read `~/erp-api/stderr.log`. `Invalid environment configuration:` lists exactly which `.env` values are wrong. |
| `Access denied for user` / `Can't connect` | Wrong password or URL. Use `127.0.0.1` (not `localhost`); percent-encode symbols in the password. |
| Login works but every action says *CSRF token missing or invalid* | The site is opened over `http://`, or `APP_URL`/`CORS_ORIGINS` is not exactly the web address. |
| Web loads, API calls fail with 500/502 | `API_URL` was wrong when the web app was built. Fix the variable and re-run the deploy for `web`. |
| Random 503 / apps restart | The account hit its memory (LVE) or process limit. Ask the host to raise it, or move to a VPS. |
| Scheduled reports / escalations do not run | The API process was idle-stopped. Add the keep-alive cron (§9). |
| Health check returns the host's HTML *503 Service Unavailable* page | The app crashes on start. Read `~/erp-api/stderr.log`. `version 'GLIBC_2.xx' not found ... .node` means a native addon needs a newer glibc than the host has: replace the addon with a pure JS/WASM package. |
| `Cannot find module ...` at start | The release folder is incomplete. Re-run the deploy; make sure `app/node_modules` exists on the server. |

## 9. Operations

**Keep-alive (needed because there is no Redis worker).** cPanel → Advanced → *Cron Jobs*, every 5 minutes:

```
*/5 * * * * curl -fsS https://api.example.com/api/v1/health > /dev/null 2>&1
```

**Backups.** Use cPanel → *Backup* for full backups and also schedule a database dump (cPanel → Cron Jobs, daily):

```
0 2 * * * mysqldump --single-transaction --routines --triggers -u cpuser_erp -p'THE_PASSWORD' cpuser_erp | gzip > /home/cpuser/backups/erp-$(date +\%F).sql.gz
```

Back up `/home/cpuser/erp-storage` (uploaded documents) and the `.env` file too. Restoring needs the same `ENCRYPTION_KEY`.

**Logs.** `~/erp-api/stderr.log` and cPanel → *Metrics → Errors*. Set `LOG_LEVEL=info` (default).

**Updating Node.** Change the version in the Node.js App page, then run a deploy so `app/` restarts on it. The code needs Node 22+.

## 10. Triggers on shared hosting (MySQL/MariaDB specifics)

The database guards that PostgreSQL did with constraints (append-only audit/journal tables, closed fiscal periods, "no overlapping leave/shifts/postings", unique-where-not-deleted indexes) are MySQL **triggers**. Creating triggers needs the `TRIGGER` privilege, which "ALL PRIVILEGES" includes.

* **MariaDB** (most cPanel hosts): binary logging is normally off, nothing more is needed.
* **MySQL 8 with binary logging on** and a non-SUPER user: creation fails with error 1419. Ask the host to set `log_bin_trust_function_creators = 1` (it is a normal request on shared MySQL). If they refuse, you can only run this application on a database where triggers can be created (MariaDB, or a VPS). As a last resort you can mark the trigger migration as applied (`prisma migrate resolve --applied 00000000000002_integrity_triggers`), but then the append-only protection, the period lock and the overlap checks do not exist at the database level; the application still performs the main business checks, but this is **not recommended** for accounting data.
* The API runs its connections at **READ COMMITTED**. If a write fails with error 1665 (*"Cannot execute statement: impossible to write to binary log since BINLOG_FORMAT = STATEMENT"*), ask the host to use `binlog_format=ROW` or `MIXED`.
* Differences from the PostgreSQL build are listed in [mysql-migration.md](mysql-migration.md).

## 11. If you cannot use SSH deploys

* **No SSH at all**: run `scripts/build-release.sh` on your computer (`API_URL=https://api.example.com scripts/build-release.sh`), zip `release/api/app` and `release/web/app`, upload and extract them with cPanel File Manager into `erp-api/app` and `erp-web/app` (plus `release/*/app.js`), then press *Restart* on each Node.js App page. Run the migrations from your computer: add your IP in cPanel → *Remote MySQL*, then
  `DATABASE_MIGRATOR_URL="mysql://cpuser_erp:PASSWORD@yourserver:3306/cpuser_erp" pnpm --filter @erp/api exec prisma migrate deploy` and set `MIGRATION_MODE=skip` if you still use the workflow for other parts.
* **SSH works but no rsync**: nothing to do; the workflow detects it and uses `tar` over SSH.

## 12. Checklist

- [ ] Two domains with valid HTTPS
- [ ] Database created, ALL PRIVILEGES, collation `utf8mb4_unicode_ci`
- [ ] SSH key imported **and authorized**; `ssh` and the tunnel test work
- [ ] Two Node.js apps (Node 22, startup file `app.js`)
- [ ] `/home/cpuser/erp-api/.env` filled in, mode 600; `/home/cpuser/erp-storage` exists
- [ ] GitHub environment `production` with all secrets and variables
- [ ] First deploy green; `/api/v1/health/ready` says ready
- [ ] `pnpm --filter @erp/api bootstrap` run once; first login works and password changed
- [ ] Keep-alive cron and daily database backup scheduled
