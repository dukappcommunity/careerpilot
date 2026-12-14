// When listings open, change or close: ping IndexNow (Bing and others; Google does not use it) and purge the
// listing URLs from Cloudflare's edge cache. Both are optional and best-effort (configured by env).
const env = (k) => Deno.env.get(k);

export const listingUrl = (o) => `${env('SITE_URL') ?? ''}/${o.type === 'job' ? 'jobs' : 'scholarships'}/${o.slug}`;

export async function announce(urls) {
  const list = [...new Set(urls)].filter(Boolean).slice(0, 1000);
  if (!list.length || !env('SITE_URL')) return;
  const host = new URL(env('SITE_URL')).host;
  const tasks = [];
  if (env('INDEXNOW_KEY')) {
    tasks.push(fetch('https://api.indexnow.org/indexnow', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: env('INDEXNOW_KEY'), keyLocation: `${env('SITE_URL')}/${env('INDEXNOW_KEY')}.txt`, urlList: list }),
    }));
  }
  if (env('CF_ZONE_ID') && env('CF_API_TOKEN')) {
    for (let i = 0; i < list.length; i += 30) {
      tasks.push(fetch(`https://api.cloudflare.com/client/v4/zones/${env('CF_ZONE_ID')}/purge_cache`, {
        method: 'POST', headers: { Authorization: `Bearer ${env('CF_API_TOKEN')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: list.slice(i, i + 30) }),
      }));
    }
  }
  const results = await Promise.allSettled(tasks);
  for (const r of results) if (r.status === 'rejected') console.error('[announce]', r.reason?.message);
}
