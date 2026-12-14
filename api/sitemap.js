// Vercel: /sitemap.xml (index) and /sitemaps/{static,jobs,scholarships,guides}.xml
import { publicEnv, sitemap, sitemapIndex } from '../functions/_lib/public-handlers.js';

export async function GET(request) {
  const url = new URL(request.url);
  const base = publicEnv(process.env).siteUrl ?? url.origin;
  const name = url.searchParams.get('name');
  return name ? sitemap(name, process.env, base) : sitemapIndex(base);
}
