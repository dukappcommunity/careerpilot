// ReliefWeb API v2 (UN OCHA), jobs from NGOs, UN agencies and international organizations: https://apidoc.reliefweb.int/
// Every request needs an appname approved by ReliefWeb (config.appname). Without one the source cannot run.
// The organization that posted the job is the listing's organization; ReliefWeb's page is the source and apply link.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'reliefweb', type: 'job', accessMethod: 'official_api', docs: 'https://apidoc.reliefweb.int/' };

/** Rwanda, East Africa and neighbours by default; config.countries (ISO3) overrides. */
export const DEFAULT_COUNTRIES = ['RWA', 'KEN', 'UGA', 'TZA', 'BDI', 'COD', 'ETH', 'SSD', 'SOM'];

export function buildUrl(config = {}) {
  const appname = config.appname;
  if (!appname || !/^[A-Za-z0-9._-]{3,}$/.test(appname)) throw new Error('reliefweb: config.appname missing. Request an appname from ReliefWeb (https://apidoc.reliefweb.int/), then add it to this source.');
  const countries = Array.isArray(config.countries) && config.countries.length ? config.countries : DEFAULT_COUNTRIES;
  const p = new URLSearchParams({ appname, profile: 'full', limit: String(Math.min(Number(config.limit ?? 200), 500)), 'sort[]': 'date.created:desc', 'filter[field]': 'country.iso3' });
  for (const c of countries) if (/^[A-Z]{3}$/.test(c)) p.append('filter[value][]', c);
  return `https://api.reliefweb.int/v2/jobs?${p}`;
}

export async function fetch(ctx) {
  const res = await getJson(ctx, buildUrl(ctx.source.config));
  const items = res.data?.data ?? [];
  return { items, allIds: items.map((j) => String(j.id)) };
}

export function normalize(raw) {
  const f = raw.fields ?? {};
  const description = htmlToMarkdown([f.body_html ?? f.body, f.how_to_apply_html ?? f.how_to_apply ? `\n## How to apply\n${f.how_to_apply_html ?? f.how_to_apply}` : ''].filter(Boolean).join('\n'));
  const cities = (f.city ?? []).map((c) => c.name);
  const countries = (f.country ?? []).map((c) => c.name);
  const locations = cities.length ? cities.map((c) => `${c}, ${countries[0] ?? ''}`.replace(/, $/, '')) : countries;
  const url = f.url_alias ?? f.url ?? `https://reliefweb.int/job/${raw.id}`;
  const level = (f.experience ?? []).map((e) => e.name).join(' ');
  return {
    type: 'job',
    external_id: String(raw.id),
    title: f.title?.trim(),
    organization: String(f.source?.[0]?.name ?? 'ReliefWeb').trim(),
    organization_domain: null,
    logo_url: null,
    source_url: url,
    application_url: url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(f.date?.created),
    deadline: isoOrNull(f.date?.closing),
    locations,
    remote_type: remoteTypeFrom(...locations, /home-based|remote/i.test(f.title ?? '') ? 'remote' : ''),
    employment_type: (f.type ?? []).some((t) => /intern/i.test(t.name)) ? 'internship' : (f.type ?? []).some((t) => /consult/i.test(t.name)) ? 'contract' : null,
    category: categoryFrom(f.title, (f.career_categories ?? []).map((c) => c.name).join(' '), level),
    skills: skillsFrom(f.title, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
