#!/usr/bin/env bash
# Builds the two self-contained folders that get uploaded to cPanel:
#   release/api  -> app.js + app/ (compiled API, production node_modules, prisma migrations)
#   release/web  -> app.js + app/ (Next.js standalone server, static assets)
#
#   API_URL=https://api.example.com scripts/build-release.sh [api|web|all]
#
# API_URL is the public URL of the API. Next.js bakes it into the web build (the /api/v1 proxy rewrite), so it must be
# known at build time. Requires pnpm and Node 22+, and a prior `pnpm install --frozen-lockfile`.
set -euo pipefail

TARGET="${1:-all}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/release"
cd "$ROOT"

build_api() {
  echo "==> API"
  rm -rf "$OUT/api"
  mkdir -p "$OUT/api"
  pnpm --filter @erp/api exec prisma generate
  pnpm --filter @erp/api build
  # --legacy: a flat, real-file node_modules (no pnpm symlink store), which is what Passenger/CloudLinux expects
  pnpm --filter @erp/api deploy --prod --legacy "$OUT/api/app"
  rm -rf "$OUT/api/app/src" "$OUT/api/app/test" "$OUT/api/app/dist"
  rm -f "$OUT/api/app/prisma.config.ts" "$OUT/api/app/eslint.config.mjs" "$OUT/api/app/jest.config.js" "$OUT/api/app"/tsconfig*.json
  cp -r apps/api/dist "$OUT/api/app/dist"
  cp deploy/cpanel/prisma.config.js "$OUT/api/app/prisma.config.js"
  cp deploy/cpanel/api.app.js "$OUT/api/app.js"
  test -f "$OUT/api/app/dist/main.js"
  test -f "$OUT/api/app/prisma/migrations/migration_lock.toml"
}

build_web() {
  echo "==> Web"
  : "${API_URL:?Set API_URL to the public API URL, e.g. https://api.example.com}"
  rm -rf "$OUT/web"
  mkdir -p "$OUT/web"
  API_URL="$API_URL" pnpm --filter @erp/web build
  cp -a apps/web/.next/standalone "$OUT/web/app"
  # pnpm's symlinked layout (and packages Next's tracing misses, e.g. @swc/helpers) do not resolve on cPanel: flatten it
  node scripts/flatten-standalone.cjs "$OUT/web/app"
  mkdir -p "$OUT/web/app/apps/web/.next"
  cp -r apps/web/.next/static "$OUT/web/app/apps/web/.next/static"
  if [ -d apps/web/public ]; then cp -r apps/web/public "$OUT/web/app/apps/web/public"; fi
  cp deploy/cpanel/web.app.js "$OUT/web/app.js"
  test -f "$OUT/web/app/apps/web/server.js"
}

case "$TARGET" in
  api) build_api ;;
  web) build_web ;;
  all) build_api; build_web ;;
  *) echo "usage: $0 [api|web|all]" >&2; exit 2 ;;
esac
echo "Release written to $OUT"
