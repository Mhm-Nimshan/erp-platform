#!/usr/bin/env node
// Makes the Next.js "standalone" output resolvable without pnpm's symlink layout.
//
//   node scripts/flatten-standalone.cjs <standalone dir>
//
// pnpm keeps every package in node_modules/.pnpm/<name>@<ver>/node_modules/<name> and links its dependencies beside it.
// Next's output file tracing copies that layout, but misses some runtime dependencies (e.g. @swc/helpers) and the
// symlinks are not followed reliably on cPanel / CloudLinux, so the server starts and then every page fails with
// "Cannot find module '@swc/helpers/_/_interop_require_default'".
//
// Fix: copy every dependency into the top-level node_modules as real files (first one wins, like npm's hoisting), and
// add the packages tracing is known to miss from the installed copy in this repo. Node then finds them by walking up
// from any package, with no symlinks involved.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(process.argv[2] ?? '');
const nm = path.join(root, 'node_modules');
const store = path.join(nm, '.pnpm');

let copied = 0;
function hoist(src, dest) {
  if (fs.existsSync(dest) || !fs.existsSync(src)) return; // already there, or a dangling link (untraced package)
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, dereference: true });
  copied += 1;
}

for (const entry of fs.existsSync(store) ? fs.readdirSync(store) : []) {
  const inner = path.join(store, entry, 'node_modules');
  if (!fs.existsSync(inner)) continue;
  for (const name of fs.readdirSync(inner)) {
    if (name.startsWith('.')) continue;
    if (name.startsWith('@')) {
      for (const sub of fs.readdirSync(path.join(inner, name))) hoist(path.join(inner, name, sub), path.join(nm, name, sub));
    } else {
      hoist(path.join(inner, name), path.join(nm, name));
    }
  }
}

// Packages that Next needs at run time but that file tracing leaves out of the standalone output.
const repoWeb = path.resolve(__dirname, '..', 'apps', 'web');
const nextDir = fs.realpathSync(path.dirname(require.resolve('next/package.json', { paths: [repoWeb] })));
for (const pkg of ['@swc/helpers', 'tslib']) {
  let manifest;
  try {
    manifest = require.resolve(`${pkg}/package.json`, { paths: [nextDir, path.dirname(nextDir)] });
  } catch {
    continue; // not installed (some Next versions do not need it)
  }
  hoist(path.dirname(manifest), path.join(nm, ...pkg.split('/')));
}

console.log(`flatten-standalone: hoisted ${copied} package(s) into node_modules`);
const must = ['@swc/helpers', 'next'];
const missing = must.filter((p) => !fs.existsSync(path.join(nm, ...p.split('/'))) && !fs.existsSync(path.join(root, 'apps', 'web', 'node_modules', ...p.split('/'))));
if (missing.length) {
  console.error(`flatten-standalone: still missing ${missing.join(', ')}`);
  process.exit(1);
}
