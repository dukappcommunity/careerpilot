// Per-listing share image (1200x630 SVG built from the listing's own fields).
// Note: some networks (Facebook, X, LinkedIn) only accept PNG/JPEG previews; see README "Known gaps".
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const wrap = (s, n) => (s.match(new RegExp(`.{1,${n}}(\\s|$)`, 'g')) ?? [s]).slice(0, 3).map((l) => l.trim());
const PASTEL = { 'it-software': '#F4C6C6', data: '#DCEBFA', design: '#C7EDDC', business: '#F8D9BC', media: '#D9D5FA', scholarships: '#E6E9F0' };

export const onRequestGet = async ({ params, env }) => {
  const slug = String(params.slug).replace(/\.svg$/, '');
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/public_opportunities?slug=eq.${encodeURIComponent(slug)}&select=title,organization,category,type&limit=1`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` },
  });
  const [o] = res.ok ? await res.json() : [];
  if (!o) return new Response('Not found', { status: 404 });
  const lines = wrap(o.title, 26);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#F7F4F1"/><rect x="40" y="40" width="1120" height="550" rx="40" fill="${PASTEL[o.category] ?? '#E6E9F0'}"/>
<text x="100" y="150" font-family="DM Sans, Arial, sans-serif" font-size="34" fill="#111">${esc(o.organization)}</text>
${lines.map((l, i) => `<text x="100" y="${250 + i * 80}" font-family="DM Sans, Arial, sans-serif" font-size="68" font-weight="600" fill="#111">${esc(l)}</text>`).join('')}
<text x="100" y="540" font-family="DM Sans, Arial, sans-serif" font-size="30" fill="#111">CareerPilot · ${o.type === 'job' ? 'Remote job' : 'Scholarship'}</text></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, s-maxage=86400' } });
};
