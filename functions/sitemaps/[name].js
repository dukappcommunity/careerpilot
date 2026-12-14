// /sitemaps/{static,jobs,scholarships,guides}.xml with lastmod, from the public sitemap_entries() RPC.
const STATIC = ['/', '/jobs', '/scholarships', '/guides', '/how-it-works', '/faq', '/about', '/editorial-policy', '/privacy', '/terms'];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const onRequestGet = async ({ params, env, request }) => {
  const kind = String(params.name).replace(/\.xml$/, '');
  if (!['static', 'jobs', 'scholarships', 'guides'].includes(kind)) return new Response('Not found', { status: 404 });
  const base = env.SITE_URL ?? new URL(request.url).origin;
  let rows = STATIC.map((path) => ({ path, lastmod: null }));
  if (kind !== 'static') {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/sitemap_entries`, {
      method: 'POST', headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_kind: kind }),
    });
    if (!res.ok) return new Response('Unavailable', { status: 503 });
    rows = await res.json();
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows
    .map((r) => `  <url><loc>${esc(base + r.path)}</loc>${r.lastmod ? `<lastmod>${r.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400' } });
};
