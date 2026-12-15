// Writes supabase/functions/<fn>/deno.json from the shared import map, so every function resolves
// bare imports (zod, supabase-js, ...) the same way locally (`supabase functions serve`) and on deploy.
// `--check` fails if any deno.json is missing or out of date (used in CI).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'supabase/functions';
const { imports } = JSON.parse(readFileSync(join(dir, 'import_map.json'), 'utf8'));
const want = `${JSON.stringify({ imports }, null, 2)}\n`;
const check = process.argv.includes('--check');
const stale = [];
for (const fn of readdirSync(dir)) {
  if (fn.startsWith('_') || !statSync(join(dir, fn)).isDirectory()) continue;
  const p = join(dir, fn, 'deno.json');
  if (existsSync(p) && readFileSync(p, 'utf8') === want) continue;
  if (check) stale.push(p);
  else writeFileSync(p, want);
}
if (stale.length) {
  console.error(`Out of date (run npm run sync:deno): ${stale.join(', ')}`);
  process.exit(1);
}
