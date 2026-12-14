// Vercel: edge-cached server rendering of /jobs, /scholarships and /guides (rewritten here by vercel.json).
// Vercel's CDN caches responses using their Cache-Control (s-maxage + stale-while-revalidate).
import { renderPage } from '../functions/_lib/public-handlers.js';

export async function GET(request) {
  const url = new URL(request.url);
  const path = url.searchParams.get('__path') || '/';
  url.searchParams.delete('__path');
  const qs = url.searchParams.toString();
  return renderPage(path.replace(/\/+$/, '') + (qs ? `?${qs}` : ''), process.env, url.origin);
}
