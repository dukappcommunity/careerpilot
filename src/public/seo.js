// <head> builder + JSON-LD. Every public page: unique title (≤60), description (≤155), canonical, OG/Twitter tags.

export const SITE = { name: 'CareerPilot', url: 'https://careerpilot.app', logo: '/favicon.svg' };

const esc = (s = '') => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clip = (s = '', n) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
// JSON-LD inside <script>: escape "<" so listing text can never close the tag.
const jsonld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

export function head({ title, description, path, noindex = false, image, jsonLd = [], siteUrl = SITE.url }) {
  const t = clip(title.includes(SITE.name) ? title : `${title} | ${SITE.name}`, 60);
  const d = clip(description ?? '', 155);
  const url = `${siteUrl}${path}`;
  const img = image ? `${siteUrl}${image}` : `${siteUrl}/og-default.svg`;
  return [
    `<title>${esc(t)}</title>`,
    `<meta name="description" content="${esc(d)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">',
    `<meta property="og:type" content="website"><meta property="og:site_name" content="${SITE.name}">`,
    `<meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}">`,
    `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(t)}"><meta name="twitter:description" content="${esc(d)}"><meta name="twitter:image" content="${esc(img)}">`,
    ...jsonLd.filter(Boolean).map(jsonld),
  ].join('\n');
}

export const organizationLd = (siteUrl = SITE.url) => ({
  '@context': 'https://schema.org', '@type': 'Organization', name: SITE.name, url: siteUrl, logo: `${siteUrl}${SITE.logo}`,
  description: 'Remote jobs and funded scholarships, matched to you, with every application under your control.',
});

export const websiteLd = (siteUrl = SITE.url) => ({
  '@context': 'https://schema.org', '@type': 'WebSite', name: SITE.name, url: siteUrl,
  potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${siteUrl}/jobs?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
});

export const breadcrumbLd = (items, siteUrl = SITE.url) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${siteUrl}${path}` })),
});

const EMPLOYMENT = { full_time: 'FULL_TIME', part_time: 'PART_TIME', contract: 'CONTRACTOR', freelance: 'CONTRACTOR', internship: 'INTERN', temporary: 'TEMPORARY' };
const UNIT = { hour: 'HOUR', day: 'DAY', week: 'WEEK', month: 'MONTH', year: 'YEAR' };

/**
 * JobPosting on open job pages only (removed as soon as a job closes), and only when the source's terms allow
 * passing the job to Google Jobs (sources.allow_structured_data).
 */
export function jobPostingLd(o, siteUrl = SITE.url) {
  if (o.type !== 'job' || !['open', 'closing_soon'].includes(o.status) || !o.allow_structured_data || !o.summary) return null;
  const remote = ['fully_remote', 'remote_regions'].includes(o.remote_type);
  const ld = {
    '@context': 'https://schema.org/', '@type': 'JobPosting', title: o.title,
    description: `<p>${esc(o.summary)}</p>${(o.requirements ?? []).length ? `<ul>${o.requirements.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}`,
    datePosted: o.posted_at, hiringOrganization: { '@type': 'Organization', name: o.organization, ...(o.organization_domain ? { sameAs: `https://${o.organization_domain}` } : {}) },
    identifier: { '@type': 'PropertyValue', name: SITE.name, value: o.id }, url: `${siteUrl}/jobs/${o.slug}`, directApply: false,
  };
  if (o.deadline) ld.validThrough = o.deadline;
  if (EMPLOYMENT[o.employment_type]) ld.employmentType = EMPLOYMENT[o.employment_type];
  if (remote) {
    ld.jobLocationType = 'TELECOMMUTE';
    const countries = o.eligible_countries?.length ? o.eligible_countries : null;
    ld.applicantLocationRequirements = countries ? countries.map((c) => ({ '@type': 'Country', name: c })) : { '@type': 'AdministrativeArea', name: 'Worldwide' };
  } else if (o.locations?.length) {
    ld.jobLocation = { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: o.locations[0] } };
  }
  if (o.salary_min != null || o.salary_max != null) {
    ld.baseSalary = { '@type': 'MonetaryAmount', currency: o.salary_currency ?? 'USD', value: { '@type': 'QuantitativeValue', ...(o.salary_min != null ? { minValue: o.salary_min } : {}), ...(o.salary_max != null ? { maxValue: o.salary_max } : {}), unitText: UNIT[o.salary_period] ?? 'YEAR' } };
  }
  return ld;
}

/** MonetaryGrant (funder + amount), inside an EducationalOccupationalProgram when tied to a degree. */
export function scholarshipLd(o, siteUrl = SITE.url) {
  if (o.type !== 'scholarship') return null;
  const stipend = o.coverage?.stipend;
  const grant = {
    '@type': 'MonetaryGrant', name: o.title, url: `${siteUrl}/scholarships/${o.slug}`, description: o.summary ?? undefined,
    funder: { '@type': 'Organization', name: o.organization },
    ...(stipend?.amount ? { amount: { '@type': 'MonetaryAmount', currency: stipend.currency ?? 'USD', value: stipend.amount } } : {}),
  };
  if (!(o.degree_levels ?? []).length) return { '@context': 'https://schema.org', ...grant };
  return {
    '@context': 'https://schema.org', '@type': 'EducationalOccupationalProgram', name: o.title, url: `${siteUrl}/scholarships/${o.slug}`,
    educationalCredentialAwarded: o.degree_levels.join(', '), provider: { '@type': 'Organization', name: o.host_institution ?? o.organization },
    ...(o.deadline ? { applicationDeadline: o.deadline.slice(0, 10) } : {}),
    funding: grant,
  };
}

export const articleLd = (g, siteUrl = SITE.url) => ({
  '@context': 'https://schema.org', '@type': 'Article', headline: g.title, description: g.description, dateModified: g.updated_at,
  author: { '@type': 'Organization', name: g.author ?? SITE.name, url: `${siteUrl}/about` }, publisher: { '@type': 'Organization', name: SITE.name, url: siteUrl },
  mainEntityOfPage: `${siteUrl}/guides/${g.slug}`,
});
