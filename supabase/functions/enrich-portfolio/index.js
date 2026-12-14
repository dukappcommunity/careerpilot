// Validate a portfolio link and, where an official public API exists (GitHub, ORCID), pull public data.
// Enrichment is shown to the user; skills are only added to the profile when the user accepts them.
import { z } from 'zod';
import { HttpError, json, rateLimit, readJson, requireUser, serve } from '../_shared/http.js';
import { canonicalSkills } from '../_shared/core/skills.js';

const UA = 'CareerPilotBot/1.0 (+https://careerpilot.app/editorial-policy)';

async function resolves(url) {
  try {
    let res = await fetch(url, { method: 'HEAD', redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    if (res.status === 405 || res.status === 403) res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    // LinkedIn and some sites refuse bots (999/403): treat as "could not check", not broken.
    return res.ok ? 'ok' : [404, 410].includes(res.status) ? 'broken' : 'pending';
  } catch {
    return 'broken';
  }
}

async function github(url) {
  const m = new URL(url).pathname.match(/^\/([A-Za-z0-9-]{1,39})\/?$/);
  if (!m) return null;
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': UA, ...(Deno.env.get('GITHUB_TOKEN') ? { Authorization: `Bearer ${Deno.env.get('GITHUB_TOKEN')}` } : {}) };
  const res = await fetch(`https://api.github.com/users/${m[1]}/repos?sort=pushed&per_page=30&type=owner`, { headers });
  if (!res.ok) return null;
  const repos = (await res.json()).filter((r) => !r.fork);
  const langs = {};
  for (const r of repos) if (r.language) langs[r.language] = (langs[r.language] ?? 0) + 1;
  const top = repos.sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 6)
    .map((r) => ({ name: r.name, url: r.html_url, description: r.description, language: r.language, stars: r.stargazers_count, topics: r.topics ?? [] }));
  return {
    source: 'GitHub API',
    top_repositories: top,
    languages: Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([l]) => l),
    topics: [...new Set(top.flatMap((r) => r.topics))].slice(0, 15),
    suggested_skills: canonicalSkills(Object.keys(langs)),
  };
}

async function orcid(url) {
  const id = new URL(url).pathname.replace(/\//g, '');
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id)) return null;
  const res = await fetch(`https://pub.orcid.org/v3.0/${id}/works`, { headers: { Accept: 'application/json', 'User-Agent': UA } });
  if (!res.ok) return null;
  const body = await res.json();
  const works = (body.group ?? []).slice(0, 10).map((g) => {
    const s = g['work-summary']?.[0];
    return { title: s?.title?.title?.value, year: s?.['publication-date']?.year?.value, venue: s?.['journal-title']?.value ?? null };
  });
  return { source: 'ORCID public API', publications: works };
}

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const { link_id } = await readJson(req, z.object({ link_id: z.uuid() }));
  await rateLimit(admin, `enrich:${user.id}`, 30, 3600);
  const { data: link } = await admin.from('portfolio_links').select('*').eq('id', link_id).eq('user_id', user.id).single();
  if (!link) throw new HttpError(404, 'Link not found');
  const host = new URL(link.url).hostname;
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(host)) throw new HttpError(400, 'Not a public link');
  const status = await resolves(link.url);
  let enrichment = {};
  if (status !== 'broken') {
    if (link.type === 'github' || host === 'github.com') enrichment = (await github(link.url)) ?? {};
    if (link.type === 'orcid' || host === 'orcid.org') enrichment = (await orcid(link.url)) ?? {};
  }
  await admin.from('portfolio_links').update({ status, verified_at: new Date().toISOString(), enrichment }).eq('id', link.id);
  return json(req, { status, enrichment });
});
