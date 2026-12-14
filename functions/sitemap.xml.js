// Sitemap index: one sitemap per type, rebuilt daily (cached at the edge for a day).
export const onRequestGet = ({ request, env }) => {
  const base = env.SITE_URL ?? new URL(request.url).origin;
  const today = new Date().toISOString().slice(0, 10);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['static', 'jobs', 'scholarships', 'guides']
    .map((k) => `  <sitemap><loc>${base}/sitemaps/${k}.xml</loc><lastmod>${today}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, s-maxage=86400' } });
};
