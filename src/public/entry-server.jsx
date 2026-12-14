// Server renderer for public pages. Bundled by `vite build --ssr` into functions/_lib/ssr/ and used by
// scripts/prerender.mjs (static pages at build time) and Cloudflare Pages Functions (listing pages at the edge).
import { renderToString } from 'react-dom/server';
import PublicApp from './PublicApp';
import { resolve, STATIC_PATHS } from './routes';
import { createPublicDb, keyHeaders } from './db';

export { STATIC_PATHS, createPublicDb, keyHeaders };

/**
 * @param {string} url       pathname + search
 * @param {string} template  built public.html (contains <!--app-head--> and <!--app-html-->)
 * @param {{ db, siteUrl }} ctx
 */
export async function render(url, template, ctx) {
  const u = new URL(url, 'http://x');
  const r = await resolve(u.pathname, { ...ctx, search: u.search });
  const html = renderToString(<PublicApp page={r.page} data={r.data} />);
  const out = template
    .replace('<!--app-head-->', r.head)
    .replace('<!--app-html-->', html)
    .replace('<!--app-data-->', '');
  return { status: r.status, html: out, cache: r.cache };
}
