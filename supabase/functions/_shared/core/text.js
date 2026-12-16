// Text helpers shared by Edge Functions (Deno) and the browser/tests (Node). Pure JS, no runtime-specific APIs.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•' };

const ACCENTS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327', ring: '\u030a' };
const MORE_ENTITIES = { laquo: '«', raquo: '»', euro: '€', pound: '£', copy: '©', reg: '®', trade: '™', deg: '°', middot: '·', sbquo: '‚', bdquo: '„', oelig: 'œ', OElig: 'Œ', aelig: 'æ', AElig: 'Æ', szlig: 'ß', times: '×', shy: '' };

export function decodeEntities(s = '') {
  return String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    if (ENTITIES[e.toLowerCase()]) return ENTITIES[e.toLowerCase()];
    // Accented letters (&eacute; &agrave; &ccedil; ...), common in French and Portuguese postings.
    const acc = e.match(/^([a-z])(acute|grave|circ|uml|tilde|cedil|ring)$/i);
    if (acc) return `${acc[1]}${ACCENTS[acc[2].toLowerCase()]}`.normalize('NFC');
    return MORE_ENTITIES[e] ?? m;
  });
}

/**
 * Convert untrusted listing HTML to plain Markdown at ingestion. Scripts, styles, iframes, forms, images and every
 * attribute except http(s)/mailto link targets are dropped. The output is rendered with raw HTML disabled.
 */
export function htmlToMarkdown(input = '') {
  let html = String(input);
  // Greenhouse returns entity-escaped HTML.
  if (/&lt;\/?[a-z]/i.test(html) && !/<[a-z]/i.test(html)) html = decodeEntities(html);
  html = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|noscript|form|svg|template|head)[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|img|input|button|link|meta)\b[^>]*>/gi, '');

  html = html
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n## $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
    .replace(/<h[3-6][^>]*>([\s\S]*?)<\/h[3-6]>/gi, '\n\n### $1\n\n')
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, inner) => (inner.trim() ? `**${inner.trim()}**` : ''))
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, inner) => (inner.trim() ? `*${inner.trim()}*` : ''))
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => {
      const url = decodeEntities(href).trim();
      const label = text.replace(/<[^>]+>/g, '').trim() || url;
      return /^(https?:|mailto:)/i.test(url) ? `[${label.replace(/[[\]]/g, '')}](${url.replace(/[()\s]/g, encodeURIComponent)})` : label;
    })
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|ul|ol|table|tr)>/gi, '\n\n')
    .replace(/<(td|th)[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  return decodeEntities(html)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+(?=\S)(?!- )/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function stripMarkdown(md = '') {
  return String(md).replace(/[#*_`>[\]]|\(https?:[^)]+\)/g, '').replace(/\s+/g, ' ').trim();
}

export function normalizeTitle(title = '') {
  return String(title)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\((m\/f\/d|f\/m\/d|m\/w\/d|all genders)\)/g, '')
    .replace(/\b(remote|fully remote|100% remote|work from home|wfh|anywhere|worldwide)\b/g, '')
    .replace(/\bsr\b\.?/g, 'senior')
    .replace(/\bjr\b\.?/g, 'junior')
    .replace(/\bengr?\b\.?/g, 'engineer')
    .replace(/\bdev\b/g, 'developer')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeOrg(org = '') {
  return String(org)
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|limited|gmbh|s\.?a|plc|co|corp|corporation|company)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slugify(s = '', max = 70) {
  return String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** Short, stable base-36 suffix from a string (FNV-1a), used in readable URLs: /jobs/senior-data-analyst-acme-remote-8f3k2 */
export function shortHash(s = '', len = 5) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(len, '0').slice(-len);
}

export function listingSlug({ title, organization, remote, externalKey }) {
  const base = slugify([title, organization, remote ? 'remote' : ''].filter(Boolean).join(' '), 80);
  return `${base}-${shortHash(externalKey || `${title}|${organization}`)}`;
}

/** Deterministic JSON (sorted keys) so equal payloads hash equally. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function wordCount(s = '') {
  const t = String(s).trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Truncate untrusted text for prompts without cutting mid-word. */
export function clip(s = '', max = 12000) {
  const t = String(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ') > max * 0.8 ? cut.lastIndexOf(' ') : max);
}
