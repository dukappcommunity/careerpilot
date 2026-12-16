// Description sections without AI: split a posting by its own headings ("Responsibilities", "Qualifications",
// "What we offer", "About us", ...) and copy the text under each into the four CareerPilot sections.
// Nothing is written that is not in the posting: text under headings we do not recognize, and text before the
// first heading, is left out rather than guessed. The AI step replaces this when it is available.
import { sectionsOrNull } from './merge.js';

const NOT_ABOUT_ORG = /\b(role|position|job|post|you|opportunit|assignment|vacanc|team|program+e|project|internship|poste|stelle)\b/;
// English, French and German heading words (KigaliStore carries French postings; Arbeitnow German ones).
const KINDS = [
  ['stop', /\b(how to apply|application (process|procedure|instructions|requirements)|to apply|apply now|submission|deadline|closing date|equal opportunit|disclaimer|diversity|special notice|considerations|note to applicants|important note|notice|recruitment process|selection process|assessment|screening|contact|share this|similar jobs|related jobs|work location|expected duration|duty station|dossier de candidature|comment postuler|modalit[eé]s de (candidature|soumission)|date limite|pi[eè]ces [aà] fournir|composition du dossier|bewerbung|kontakt)\b/],
  ['about', /^(about (us|the (company|organi[sz]ation|employer|client|firm|institution))|about [\p{L}0-9&.' -]{2,40}$|who we are|who are we|company (overview|description|profile|background)|our (mission|story|company|organi[sz]ation|vision)|organi[sz]ation(al)? (setting|context|background|overview)|org\.? setting|background|context|the (company|organi[sz]ation|employer)|pr[eé]sentation (de|du) (l.organisation|l.entreprise|la soci[eé]t[eé]|projet|programme)|contexte|qui sommes[- ]nous|[aà] propos|[uü]ber uns|wer wir sind)/u],
  ['offer', /\b(benefits?|what we offer|we offer|perks|compensation|salary|remuneration|pay|package|why (join|work)|what('s| is) in it|conditions of (service|employment)|terms of (employment|appointment)|contract (type|duration|details)|what you('ll| will) get|how [\p{L} ]{2,30} supports?|total rewards|why you('ll| will) love|rewards?|avantages|r[eé]mun[eé]ration|salaire|nous offrons|ce que nous offrons|conditions (de travail|d.emploi)|wir bieten|das bieten wir|unser angebot|was wir bieten|deine vorteile|ihre vorteile)\b/u],
  ['requirements', /\b(requirements?|qualifications?|what we('re| are) looking for|who you are|about you|skills|experience|education|competenc(y|ies)|profile|must[- ]haves?|nice[- ]to[- ]haves?|eligibility|you (have|bring|are)|what you bring|what you('ll| will) bring|what you need|ideal candidate|required|desired|preferred|languages?|knowledge|attributes|profil|exigences|comp[eé]tences|crit[eè]res|formation|exp[eé]rience|langues?|dein profil|ihr profil|das bringst du mit|das bringen sie mit|anforderungen|was du mitbringst|qualifikation(en)?)\b/u],
  ['responsibilities', /\b(responsibilit(y|ies)|duties|what you('ll| will)( be)? do(ing)?|day[- ]to[- ]day|key tasks|tasks|(about|the|your|this) (role|position|job)|overview of (this|the) (role|position)|role (description|summary|overview|purpose)|job (description|summary|purpose|overview)|position (summary|description|overview)|purpose of the (role|job|position)|your mission|scope of (work|the role)|(main|key) functions|accountabilit(y|ies)|deliverables|objectives|in this role|you will|result of service|responsabilit[eé]s|t[aâ]ches|attributions|missions?|description (du|de) poste|objectifs? (du|de) poste|deine aufgaben|ihre aufgaben|aufgaben|das erwartet (dich|sie)|was dich erwartet)\b/u],
];

function kindOf(heading, organization) {
  const h = heading.replace(/[’‘`]/g, "'").toLowerCase().replace(/^(?:[ivx]{1,4}|\d{1,2}|[a-h])[.)]\s+/, '').replace(/[*_:#]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!h || h.length > 80) return null;
  for (const [kind, re] of KINDS) {
    if (!re.test(h)) continue;
    if (kind === 'about' && /^about /.test(h) && NOT_ABOUT_ORG.test(h)) continue;
    return kind;
  }
  if (organization && h === `about ${organization.toLowerCase()}`) return 'about';
  return 'other';
}

/** A heading line, and any text that follows it on the same line ("**Responsibilities:** Lead the team"). */
function headingOf(line) {
  let m = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
  if (m) return { heading: m[1], rest: '' };
  m = line.match(/^\*\*([^*]{2,80}?)\*\*\s*(.*)$/);
  if (m) {
    const colon = /:\s*$/.test(m[1]) || /^:/.test(m[2]);
    // Bold words that simply start a sentence are not a heading.
    if (!m[2] || colon) return { heading: m[1].replace(/:\s*$/, ''), rest: m[2].replace(/^:\s*/, '') };
  }
  if (!/^[-*•\d]/.test(line) && line.length <= 70 && /:\s*$/.test(line)) return { heading: line.replace(/:\s*$/, ''), rest: '' };
  const bare = line.replace(/^(?:[IVX]{1,4}|\d{1,2}|[A-H])[.)]\s+/, '');
  if (bare.length <= 70 && /^[\p{Lu}][\p{Lu}0-9 &/,'’()-]{3,}$/u.test(bare) && /\p{Lu}{3}/u.test(bare)) return { heading: line, rest: '' };
  return null;
}

const plain = (s) => s
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*+|__/g, '')
  .replace(/^\s*(?:[-*•▪◦·●]|\d{1,2}[.)])\s+/, '')
  .replace(/\s+/g, ' ')
  .trim();

/** Shorten at a sentence end where possible, never mid-word. */
function clipText(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** { about_company, responsibilities[], requirements[], offer[] } from the posting's headings, or null. */
export function sectionsFromText(md = '', organization = '') {
  const lines = String(md).split('\n').map((l) => l.trim());
  const out = { about: [], responsibilities: [], requirements: [], offer: [] };
  let kind = null;
  for (const line of lines) {
    if (!line) continue;
    let h = headingOf(line);
    // A short plain line ("Result of Service", "Duties and Responsibilities") counts only when it names a section.
    if (!h && line.length <= 50 && !/[.;,]$/.test(line) && line.split(/\s+/).length <= 6 && !/^[-*•]/.test(line)) {
      const k = kindOf(line, organization);
      if (k && k !== 'other') h = { heading: line, rest: '' };
    }
    if (h) {
      const k = kindOf(h.heading, organization);
      // A sub-heading inside a section ("Education", "Languages") keeps the section it belongs to.
      if (k === 'other' && kind && kind !== 'stop' && h.heading.length <= 40 && !/^#{1,2}\s/.test(line)) continue;
      kind = k;
      if (h.rest && out[kind]) out[kind].push(plain(h.rest));
      continue;
    }
    if (!kind || !out[kind]) continue;
    const text = plain(line);
    if (text.length >= 3) out[kind].push(text);
  }
  const list = (a) => [...new Set(a.map((x) => clipText(x, 400)))].slice(0, 12);
  return sectionsOrNull({
    about_company: out.about.length ? clipText(out.about.join(' '), 700) : null,
    responsibilities: list(out.responsibilities),
    requirements: list(out.requirements),
    offer: list(out.offer),
  });
}
