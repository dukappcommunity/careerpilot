// Build step 3: prerender static public pages to HTML with the SSR bundle, and move the SPA shell.
//   dist/public.html  -> template (kept for the edge renderer, also copied into the functions bundle)
//   dist/app.html     -> SPA shell for /app/* and the auth screens (see public/_redirects)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIST = 'dist';
const ssr = await import(pathToFileURL(join(process.cwd(), 'functions/_lib/ssr/entry-server.js')).href);
const template = readFileSync(join(DIST, 'public.html'), 'utf8');
// Public site address: VITE_SITE_URL, else Vercel's production URL, else the placeholder domain.
const siteUrl = (process.env.VITE_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://careerpilot.app')).replace(/\/+$/, '');
const url = process.env.VITE_SUPABASE_URL;
const anonKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
const db = url && anonKey ? ssr.createPublicDb({ url, anonKey }) : null;

// The edge functions need the template at runtime: write it as a JS module next to the SSR bundle.
writeFileSync('functions/_lib/template.js', `export default ${JSON.stringify(template)};\n`);

for (const path of ssr.STATIC_PATHS) {
  // The home page lists open jobs, so hosts render it live (vercel.json rewrite, functions/index.js). A static
  // file would take precedence over the rewrite on Vercel, so it is only written for local preview and Lighthouse.
  if (path === '/' && process.env.VERCEL) continue;
  const { html, status } = await ssr.render(path, template, { db, siteUrl });
  if (status !== 200) throw new Error(`Prerender ${path} returned ${status}`);
  const out = path === '/' ? join(DIST, 'index.html') : join(DIST, path, 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`✓ prerendered ${path}`);
}
// robots.txt and llms.txt name the real site address.
for (const f of ['robots.txt', 'llms.txt']) {
  const path = join(DIST, f);
  writeFileSync(path, readFileSync(path, 'utf8').replaceAll('https://careerpilot.app', siteUrl));
}
console.log(`✓ site address: ${siteUrl}`);

const nf = await ssr.render('/404', template, { db, siteUrl });
writeFileSync(join(DIST, '404.html'), nf.html);
console.log('✓ prerendered 404.html');
