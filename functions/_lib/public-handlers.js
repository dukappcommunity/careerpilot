// Platform-neutral handlers for the public site (shared by Cloudflare Pages Functions and Vercel Functions).
// Each takes plain inputs and returns a standard Response. Data: only the public Supabase view, with the anon key.
import { createPublicDb, keyHeaders, render } from './ssr/entry-server.js';
import template from './template.js';

export const CACHE = {
  edge: 'public, max-age=0, s-maxage=900, stale-while-revalidate=86400',
  static: 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
  none: 'no-store',
};

export function publicEnv(env = {}) {
  return {
    // VITE_* first: the same values the browser app is built with, so server pages and the app always use one project.
    // (Hosting integrations may inject SUPABASE_URL / SUPABASE_ANON_KEY for another project.)
    url: env.VITE_SUPABASE_URL ?? env.SUPABASE_URL,
    anonKey: env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? env.SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_ANON_KEY,
    siteUrl: env.SITE_URL ?? env.VITE_SITE_URL ?? (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : null),
  };
}

/** Listing, category/country/level and guide pages. */
export async function renderPage(pathAndQuery, env, origin) {
  const { url, anonKey, siteUrl } = publicEnv(env);
  if (!url || !anonKey) return new Response('Public pages need VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  let out;
  try {
    out = await render(pathAndQuery, template, { db: createPublicDb({ url, anonKey }), siteUrl: siteUrl ?? origin });
  } catch (e) {
    // Safe diagnostics only (no key values): what failed, which Supabase host, which key format.
    const keyKind = anonKey.startsWith('sb_publishable_') ? 'publishable' : anonKey.startsWith('eyJ') ? 'legacy-jwt' : 'unknown';
    const reason = `${String(e.message).slice(0, 80)}; host=${URL.canParse(url) ? new URL(url).host : 'invalid-url'}; key=${keyKind}`;
    console.error('[ssr]', reason);
    return new Response('Temporarily unavailable', { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store', 'X-Error-Reason': reason } });
  }
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': out.status === 200 ? CACHE[out.cache] ?? CACHE.none : 'public, max-age=0, s-maxage=3600' };
  if (out.status !== 200) headers['X-Robots-Tag'] = 'noindex';
  return new Response(out.html, { status: out.status, headers });
}

const STATIC = ['/', '/jobs', '/scholarships', '/guides', '/how-it-works', '/faq', '/about', '/editorial-policy', '/privacy', '/terms'];
const escXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function sitemapIndex(base) {
  const today = new Date().toISOString().slice(0, 10);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['static', 'jobs', 'scholarships', 'guides']
    .map((k) => `  <sitemap><loc>${base}/sitemaps/${k}.xml</loc><lastmod>${today}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, s-maxage=86400' } });
}

export async function sitemap(name, env, base) {
  const kind = String(name ?? '').replace(/\.xml$/, '');
  if (!['static', 'jobs', 'scholarships', 'guides'].includes(kind)) return new Response('Not found', { status: 404 });
  let rows = STATIC.map((path) => ({ path, lastmod: null }));
  if (kind !== 'static') {
    const { url, anonKey } = publicEnv(env);
    const res = await fetch(`${url}/rest/v1/rpc/sitemap_entries`, {
      method: 'POST', headers: { ...keyHeaders(anonKey), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_kind: kind }),
    }).catch(() => null);
    if (!res?.ok) return new Response('Unavailable', { status: 503 });
    rows = await res.json();
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows
    .map((r) => `  <url><loc>${escXml(base + r.path)}</loc>${r.lastmod ? `<lastmod>${r.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400' } });
}

// Per-listing share image (1200x630 SVG from the listing's own fields). Some networks need PNG: see README.
const escSvg = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const wrap = (s, n) => (s.match(new RegExp(`.{1,${n}}(\\s|$)`, 'g')) ?? [s]).slice(0, 3).map((l) => l.trim());
const PASTEL = { 'it-software': '#F4C6C6', data: '#DCEBFA', design: '#C7EDDC', business: '#F8D9BC', media: '#D9D5FA', scholarships: '#E6E9F0' };

export async function ogImage(slug, env) {
  const { url, anonKey } = publicEnv(env);
  const s = String(slug ?? '').replace(/\.svg$/, '');
  const res = await fetch(`${url}/rest/v1/public_opportunities?slug=eq.${encodeURIComponent(s)}&select=title,organization,category,type&limit=1`, {
    headers: keyHeaders(anonKey),
  }).catch(() => null);
  const [o] = res?.ok ? await res.json() : [];
  if (!o) return new Response('Not found', { status: 404 });
  const lines = wrap(o.title, 26);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#F7F4F1"/><rect x="40" y="40" width="1120" height="550" rx="40" fill="${PASTEL[o.category] ?? '#E6E9F0'}"/>
<text x="100" y="150" font-family="DM Sans, Arial, sans-serif" font-size="34" fill="#111">${escSvg(o.organization)}</text>
${lines.map((l, i) => `<text x="100" y="${250 + i * 80}" font-family="DM Sans, Arial, sans-serif" font-size="68" font-weight="600" fill="#111">${escSvg(l)}</text>`).join('')}
<text x="100" y="540" font-family="DM Sans, Arial, sans-serif" font-size="30" fill="#111">CareerPilot · ${o.type === 'job' ? 'Remote job' : 'Scholarship'}</text></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, s-maxage=86400' } });
}
