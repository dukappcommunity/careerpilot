// Tiny read-only PostgREST client for public pages (edge + build). Uses only the anon key and only public views/RPCs:
// open listings and published guides, never user data.

/** Legacy anon keys are JWTs and may also go in Authorization; new publishable keys (sb_publishable_…) go only in apikey. */
export const keyHeaders = (key) => ({ apikey: key, ...(String(key).startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) });

export function createPublicDb({ url, anonKey, fetchFn = globalThis.fetch }) {
  const headers = { ...keyHeaders(anonKey), Accept: 'application/json' };
  const get = async (path) => {
    const res = await fetchFn(`${url}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const rpc = async (fn, body) => {
    const res = await fetchFn(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const enc = encodeURIComponent;
  const CARD = 'id,type,slug,title,organization,logo_url,category,posted_at,deadline,status,remote_type,employment_type,salary_min,salary_max,salary_currency,salary_period,skills,locations,allowed_timezones,degree_levels,host_country,funding_type';
  return {
    listingBySlug: async (slug) => (await get(`public_opportunities?slug=eq.${enc(slug)}&select=*&limit=1`))[0] ?? null,
    similar: (id) => rpc('similar_open', { p_id: id, p_limit: 6 }),
    listings: async ({ type, category, country, level, limit = 24, offset = 0, q }) => {
      // Every active listing, including ones whose details we could not fully verify yet (shown with a tag).
      // Rwanda first, then East Africa, Africa and roles open worldwide; newest first within each group.
      const f = [`type=eq.${type}`, 'status=in.(open,closing_soon,unverified)', `select=${CARD}`, `limit=${limit}`, `offset=${offset}`];
      if (category) f.push(`category=eq.${enc(category)}`);
      if (country) f.push(`host_country=eq.${enc(country)}`);
      if (level) f.push(`degree_levels=cs.{${enc(level)}}`);
      if (q) f.push(`or=(title.ilike.*${enc(q.replace(/[*,()]/g, ' '))}*,organization.ilike.*${enc(q.replace(/[*,()]/g, ' '))}*)`);
      try {
        return await get(`public_opportunities?${[...f, 'order=region_rank.desc,posted_at.desc.nullslast'].join('&')}`);
      } catch (e) {
        // Before the region_rank migration is applied the column does not exist (400): fall back to date order.
        if (!/DB 400/.test(e.message)) throw e;
        return get(`public_opportunities?${[...f, 'order=posted_at.desc.nullslast'].join('&')}`);
      }
    },
    guide: async (slug) => (await get(`guides?slug=eq.${enc(slug)}&published=is.true&select=*&limit=1`))[0] ?? null,
    guides: () => get('guides?published=is.true&select=slug,title,description,updated_at&order=updated_at.desc'),
    sitemap: (kind) => rpc('sitemap_entries', { p_kind: kind }),
  };
}
