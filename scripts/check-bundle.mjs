// Bundle budget check (CI fails when exceeded). Measures the JavaScript a first visit downloads for each entry:
// the entry script plus every modulepreloaded chunk, gzipped. Also checks each lazy route chunk and the web fonts.
//   node scripts/check-bundle.mjs            (after `npm run build`)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const DIST = 'dist';
const KB = 1024;
const BUDGET = { public: 70 * KB, app: 170 * KB, routeChunk: 60 * KB, fonts: 60 * KB };
// Chunks that only load on specific screens (charts in the side panel, markdown on detail pages, Zod on forms)
// count against the route-chunk budget only when they are not vendor libraries listed here.
const LAZY_VENDOR = ['charts', 'markdown', 'zod'];

const gz = (file) => gzipSync(readFileSync(join(DIST, file))).length;
const fmt = (n) => `${(n / KB).toFixed(1)} KB`;

function firstLoad(html) {
  const src = readFileSync(join(DIST, html), 'utf8');
  const files = new Set();
  for (const m of src.matchAll(/<script[^>]+type="module"[^>]+src="\/([^"]+\.js)"/g)) files.add(m[1]);
  for (const m of src.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/([^"]+\.js)"/g)) files.add(m[1]);
  return [...files];
}

let failed = false;
const check = (label, size, budget) => {
  const ok = size <= budget;
  if (!ok) failed = true;
  console.log(`${ok ? '✓' : '✗'} ${label}: ${fmt(size)} (budget ${fmt(budget)})`);
};

for (const [entry, budget] of [['public.html', BUDGET.public], ['app.html', BUDGET.app]]) {
  const files = firstLoad(entry);
  const total = files.reduce((a, f) => a + gz(f), 0);
  check(`first load ${entry}`, total, budget);
  for (const f of files) console.log(`    ${f} ${fmt(gz(f))}`);
}

const initial = new Set([...firstLoad('public.html'), ...firstLoad('app.html')]);
for (const f of readdirSync(join(DIST, 'assets')).filter((x) => x.endsWith('.js'))) {
  const path = `assets/${f}`;
  if (initial.has(path) || LAZY_VENDOR.some((v) => f.startsWith(`${v}-`))) continue;
  const size = gz(path);
  if (size > BUDGET.routeChunk) check(`route chunk ${f}`, size, BUDGET.routeChunk);
}

const fonts = readdirSync(join(DIST, 'fonts')).reduce((a, f) => a + statSync(join(DIST, 'fonts', f)).size, 0);
check('web fonts', fonts, BUDGET.fonts);
process.exit(failed ? 1 : 0);
