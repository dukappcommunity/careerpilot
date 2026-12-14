// Cloudflare Pages: shared handlers + Cloudflare's edge cache (stale-while-revalidate via Cache-Control).
import { renderPage } from './public-handlers.js';

export async function renderPublic(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const cache = caches.default;
  const key = new Request(url.toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await renderPage(url.pathname + url.search, env, url.origin);
  if (res.status === 200 && !url.search && /s-maxage/.test(res.headers.get('Cache-Control') ?? '')) context.waitUntil(cache.put(key, res.clone()));
  return res;
}

/** Drop changed URLs from the edge cache. */
export async function purge(urls) {
  await Promise.all(urls.map((u) => caches.default.delete(new Request(u))));
}
