// Key facts table: identical on public pages (server-rendered) and in the app. Facts are in the HTML itself.
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL, REMOTE_LABEL, countryName, fmtDate } from '@/lib/format';
import { formatMoney } from '@core/currency.js';

function fundingText(o) {
  const c = o.coverage ?? {};
  const parts = [c.tuition && 'tuition', c.stipend?.amount && `stipend ${formatMoney(c.stipend.amount, c.stipend.currency ?? 'USD')}${c.stipend.period ? `/${c.stipend.period}` : ''}`, c.travel && 'travel', c.insurance && 'insurance', c.housing && 'housing'].filter(Boolean);
  const kind = o.funding_type === 'full' ? 'Fully funded' : o.funding_type === 'partial' ? 'Partially funded' : 'Funding not stated';
  return parts.length ? `${kind}: ${parts.join(', ')}` : kind;
}

function payText(o) {
  if (o.salary_min == null && o.salary_max == null) return 'Not listed';
  const cur = o.salary_currency ?? 'USD';
  const r = o.salary_min != null && o.salary_max != null && o.salary_min !== o.salary_max ? `${formatMoney(o.salary_min, cur)}–${formatMoney(o.salary_max, cur)}` : formatMoney(o.salary_min ?? o.salary_max, cur);
  return `${r} per ${o.salary_period ?? 'year'}`;
}

export function eligibilityText(o) {
  if (o.type === 'scholarship') {
    const e = o.eligibility ?? {};
    const bits = [
      e.citizenships?.length ? `Citizens of ${e.citizenships.slice(0, 8).map((c) => countryName(c)).join(', ')}${e.citizenships.length > 8 ? ' and others' : ''}` : 'Open to all nationalities (as listed)',
      e.max_age ? `up to age ${e.max_age}` : null,
      e.min_gpa ? `minimum grade ${e.min_gpa}` : null,
      e.language_tests?.ielts ? `IELTS ${e.language_tests.ielts}+` : null,
      e.work_experience_years ? `${e.work_experience_years}+ years' work experience` : null,
    ];
    return bits.filter(Boolean).join('; ');
  }
  if (o.eligible_countries?.length) return `Candidates in ${o.eligible_countries.map((c) => countryName(c)).join(', ')}`;
  // On-site and hybrid roles are open to people who can work at the location, not "worldwide".
  const where = (o.locations ?? []).filter(Boolean).slice(0, 3).join('; ');
  if (o.remote_type === 'onsite' || o.remote_type === 'hybrid') return where ? `People able to work in ${where}` : 'Must work at the job location';
  if (o.remote_type === 'remote_regions') return where ? `Remote from ${where}` : 'Remote, some regions only: check the official page';
  if (o.remote_type === 'fully_remote') return 'Remote, open worldwide (as listed)';
  return 'Not stated: check the official page';
}

export default function KeyFacts({ o, timeZone }) {
  const rows = [
    ['Deadline', o.deadline ? `${fmtDate(o.deadline, timeZone, 'd MMM yyyy, HH:mm')} (${timeZone ?? 'Africa/Kigali'})` : 'Not stated: check the official page'],
    o.type === 'scholarship' ? ['Funding', fundingText(o)] : ['Pay', payText(o)],
    ['Eligibility', eligibilityText(o)],
    o.type === 'scholarship'
      ? ['Level', (o.degree_levels ?? []).map((l) => LEVEL_LABEL[l]).join(', ') || 'Not stated']
      : ['Type', [EMPLOYMENT_LABEL[o.employment_type], o.seniority].filter(Boolean).join(', ') || 'Not stated'],
    o.type === 'scholarship'
      ? ['Host country', [countryName(o.host_country), o.host_institution].filter(Boolean).join(', ') || 'Not stated']
      : ['Remote / time zone', [REMOTE_LABEL[o.remote_type], o.allowed_timezones?.length ? `${o.allowed_timezones[0]} to ${o.allowed_timezones.at(-1)}` : null].filter(Boolean).join(', ') || 'Not stated'],
    ['Field', CATEGORY_LABEL[o.category] ?? o.category],
    ['Official link', o.application_url || o.source_url],
    ['Last verified', o.last_verified ? fmtDate(o.last_verified, timeZone) : 'Not yet verified'],
  ];
  return (
    <table className="keyfacts">
      <caption className="sr-only">Key facts</caption>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td>{k === 'Official link' && v ? <a className="link" href={v} target="_blank" rel="noopener noreferrer nofollow">{new URL(v).hostname.replace(/^www\./, '')}</a> : v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
