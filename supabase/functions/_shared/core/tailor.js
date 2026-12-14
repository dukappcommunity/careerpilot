// Tailored resume version: REORDERS existing profile content to emphasise what a listing asks for.
// It never adds, rewrites or removes facts (accuracy rule): the tailored text contains exactly the same lines.
import { canonicalSkill, canonicalSkills, extractSkills } from './skills.js';
import { normalizeTitle } from './text.js';

const range = (a, b, current) => [a, current ? 'present' : b].filter(Boolean).join(' – ');

/** Plain-text resume lines from the profile (same renderer for the base and tailored versions). */
export function resumeLines(d = {}) {
  const c = d.contact ?? {};
  const lines = [];
  if (c.name) lines.push(c.name);
  const contact = [c.email, c.phone, c.location].filter(Boolean).join(' · ');
  if (contact) lines.push(contact);
  if (d.headline) lines.push(d.headline);
  if (d.summary) lines.push('', 'SUMMARY', d.summary);
  if ((d.skills ?? []).length) lines.push('', 'SKILLS', d.skills.map((s) => s.name).join(', '));
  if ((d.experience ?? []).length) {
    lines.push('', 'EXPERIENCE');
    for (const e of d.experience) {
      lines.push(`${e.title}, ${e.employer}${e.location ? ` (${e.location})` : ''} | ${range(e.start_date, e.end_date, e.current)}`);
      for (const a of e.achievements ?? []) lines.push(`- ${a}`);
    }
  }
  if ((d.education ?? []).length) {
    lines.push('', 'EDUCATION');
    for (const e of d.education) lines.push([e.degree ?? e.level, e.field, e.institution, range(e.start_date, e.end_date)].filter(Boolean).join(', '));
  }
  if ((d.certifications ?? []).length) lines.push('', 'CERTIFICATIONS', ...d.certifications.map((x) => `- ${[x.name, x.issuer, x.date].filter(Boolean).join(', ')}`));
  if ((d.languages ?? []).length) lines.push('', 'LANGUAGES', d.languages.map((l) => `${l.name}${l.cefr ? ` (${l.cefr})` : ''}`).join(', '));
  return lines;
}

/** Reorder skills (listing's skills first) and achievements (most relevant first) within each job. */
export function tailorProfile(d = {}, listing = {}) {
  const wanted = new Set(canonicalSkills([...(listing.skills ?? []), ...(listing.preferred_skills ?? []), ...extractSkills((listing.requirements ?? []).join(' '))]));
  const titleWords = new Set(normalizeTitle(listing.title ?? '').split(' ').filter((w) => w.length > 2));
  const relevance = (text) => {
    const t = String(text).toLowerCase();
    return extractSkills(t).filter((s) => wanted.has(s)).length * 2 + [...titleWords].filter((w) => t.includes(w)).length;
  };
  const stable = (arr, score) => arr.map((x, i) => [x, score(x), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([x]) => x);
  return {
    ...d,
    skills: stable(d.skills ?? [], (s) => (wanted.has(canonicalSkill(s.name)) ? 1 : 0)),
    experience: (d.experience ?? []).map((e) => ({ ...e, achievements: stable(e.achievements ?? [], relevance) })),
  };
}

/** Line diff (LCS): [{ type: 'same' | 'add' | 'del', text }] */
export function diffLines(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ type: 'del', text: a[i++] });
    else out.push({ type: 'add', text: b[j++] });
  }
  while (i < n) out.push({ type: 'del', text: a[i++] });
  while (j < m) out.push({ type: 'add', text: b[j++] });
  return out;
}

export function tailoredResume(profileData, listing) {
  const base = resumeLines(profileData);
  const tailored = resumeLines(tailorProfile(profileData, listing));
  return { base, tailored, diff: diffLines(base, tailored), changed: base.join('\n') !== tailored.join('\n') };
}
