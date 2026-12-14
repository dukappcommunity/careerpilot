// Shared edge renderer for Cloudflare Pages Functions: reads only the public Supabase view with the anon key,
// renders with the same React components as the build, and caches at the edge with stale-while-revalidate.
import { createPublicDb, render } from './ssr/entry-server.js';
import template from './template.js';

const HTML_CACHE = {
  edge: 'public, max-age=0, s-maxage=900, stale-while-revalidate=86400',
  static: 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
  none: 'no-store',
};

export async function renderPublic(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const cache = caches.default;
  const key = new Request(url.toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;

  const db = createPublicDb({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY });
  let out;
  try {
    out = await render(url.pathname + url.search, template, { db, siteUrl: env.SITE_URL ?? url.origin });
  } catch (e) {
    console.error('[ssr]', e.message);
    return new Response('Temporarily unavailable', { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
  }
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': HTML_CACHE[out.cache] ?? HTML_CACHE.none };
  if (out.status === 410 || out.status === 404) headers['X-Robots-Tag'] = 'noindex';
  const res = new Response(out.html, { status: out.status, headers });
  if (out.status === 200 && out.cache !== 'none' && !url.search) context.waitUntil(cache.put(key, res.clone()));
  return res;
}

/** Called by the daily ingestion (via a deploy hook / purge script) to drop changed URLs from the edge cache. */
export async function purge(urls) {
  await Promise.all(urls.map((u) => caches.default.delete(new Request(u))));
}
