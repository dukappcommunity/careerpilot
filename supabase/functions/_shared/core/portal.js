// Career-portal discovery: from an organization's careers URL, recognize the recruitment platform behind it and the
// settings a source needs. Works on the platform URL itself, or on any page that links to one.

const RULES = [
  { connector: 'greenhouse', re: /^https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i, config: (m) => ({ board: m[1].toLowerCase() }) },
  { connector: 'greenhouse', re: /^https?:\/\/boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i, config: (m) => ({ board: m[1].toLowerCase() }) },
  { connector: 'lever', re: /^https?:\/\/jobs\.(eu\.)?lever\.co\/([a-z0-9_-]+)/i, config: (m) => ({ site: m[2].toLowerCase(), ...(m[1] ? { eu: true } : {}) }) },
  { connector: 'ashby', re: /^https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i, config: (m) => ({ board: decodeURIComponent(m[1]) }) },
  { connector: 'smartrecruiters', re: /^https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([a-z0-9_-]+)/i, config: (m) => ({ company_id: m[1] }) },
  { connector: 'workable', re: /^https?:\/\/apply\.workable\.com\/([a-z0-9_-]+)/i, config: (m) => ({ account: m[1].toLowerCase() }) },
  { connector: 'workday', re: /^https?:\/\/(([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com)\/(?:[a-z]{2}-[A-Z]{2}\/)?([a-z0-9_-]+)/i, config: (m) => ({ host: m[1].toLowerCase(), tenant: m[2].toLowerCase(), site: m[3] }) },
  { connector: 'oracle_hcm', re: /^https?:\/\/([a-z0-9.-]+\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/[a-z-]+\/sites\/(CX_\d+)/i, config: (m) => ({ host: m[1].toLowerCase(), site: m[2].toUpperCase() }) },
  { connector: 'un_careers', re: /^https?:\/\/careers\.un\.org(\/|$)/i, config: () => ({}) },
];

const NOT_A_BOARD = new Set(['embed', 'jobs', 'api', 'v1', 'search', 'login', 'apply', 'en-us', 'en']);

/** The platform behind one URL, or null. */
export function detectPortal(url) {
  for (const r of RULES) {
    const m = String(url).match(r.re);
    if (!m) continue;
    const config = r.config(m);
    const id = Object.values(config).find((v) => typeof v === 'string');
    if (id && NOT_A_BOARD.has(String(id).toLowerCase())) continue;
    return { connector: r.connector, config, key: `${r.connector}:${Object.values(config).filter((v) => typeof v === 'string').join(':').toLowerCase()}`.replace(/[^a-z0-9:_-]/g, '-').slice(0, 80) };
  }
  return null;
}

/** Every distinct platform linked from a page's HTML (a careers page that links to its recruitment portal). */
export function portalsInHtml(html = '') {
  const found = new Map();
  for (const [href] of String(html).matchAll(/https?:\/\/[^\s"'<>()]+/g)) {
    const p = detectPortal(href.replace(/&amp;/g, '&'));
    if (p && !found.has(p.key)) found.set(p.key, p);
  }
  return [...found.values()];
}
