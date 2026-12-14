// Guided (manual) application steps, built from the listing, admin platform notes and what we prepared.
// Accuracy rule: never invent a step. When unsure, say so ("Check the portal for additional questions").
import { docTypeFor } from './readiness.js';

const DOC_LABEL = { resume: 'Resume', cover_letter: 'Cover letter', transcript: 'Transcript', recommendation: 'Recommendation letter', passport: 'Passport copy', language_test: 'Language test certificate', certificate: 'Certificate', other: 'Document' };

/** Each required document: ready (with id), needs_update (expired / not scanned), or missing. */
export function documentChecklist(opportunity, documents = [], resumeId) {
  const wanted = new Set(['resume']);
  for (const d of opportunity.required_documents ?? []) {
    const t = docTypeFor(d);
    if (t) wanted.add(t);
  }
  return [...wanted].map((type) => {
    const candidates = documents.filter((d) => d.type === type);
    const doc = (type === 'resume' && candidates.find((d) => d.id === resumeId)) || candidates.find((d) => d.is_default) || candidates[0];
    if (!doc) return { type, label: DOC_LABEL[type] ?? type, status: 'missing' };
    const expired = doc.expires_at && new Date(doc.expires_at) < new Date();
    const unscanned = doc.scan_status !== 'clean';
    return { type, label: DOC_LABEL[type] ?? type, status: expired || unscanned ? 'needs_update' : 'ready', document: doc, reason: expired ? 'Expired' : unscanned ? 'Still being checked' : null };
  });
}

/**
 * @returns {{ steps: {id, text, who: 'you'|'prepared', prepared?: {kind, key}}[], unsure: string[], platform: object|null }}
 */
export function buildGuidedSteps({ opportunity, platformNotes = [], fields = [], checklist = [] }) {
  const url = opportunity.application_url ?? opportunity.source_url ?? '';
  const platform = platformNotes.find((p) => {
    try {
      return new RegExp(p.url_pattern, 'i').test(url);
    } catch {
      return false;
    }
  }) ?? null;
  const steps = [];
  const add = (text, who, prepared) => steps.push({ id: `s${steps.length + 1}`, text, who, ...(prepared ? { prepared } : {}) });

  add(`Open the official application page${platform ? ` (${platform.platform})` : ''}.`, 'you');
  if (platform) for (const s of platform.steps ?? []) add(s, 'you');
  else add('Create an account or sign in on the application site if it asks you to.', 'you');

  for (const c of checklist) {
    if (c.status === 'ready') add(`Upload your ${c.label.toLowerCase()}${c.document?.version_label ? ` (${c.document.version_label})` : ''}: ready to download.`, 'prepared', { kind: 'document', key: c.type });
    else add(`Upload your ${c.label.toLowerCase()}: ${c.status === 'missing' ? 'add it to CareerPilot first' : c.reason?.toLowerCase()}.`, 'you');
  }
  for (const f of fields.filter((x) => x.type !== 'file' && x.value && !['full_name', 'email', 'email_subject', 'email_body'].includes(x.key))) {
    add(`Paste your answer for "${f.label}".`, 'prepared', { kind: 'answer', key: f.key });
  }
  if (opportunity.apply_instructions) add(`Follow the listing's instructions: ${opportunity.apply_instructions}.`, 'you');
  add('Answer any sensitive or demographic questions yourself; we never fill these in.', 'you');
  add('Review everything on the site and submit.', 'you');
  add('Come back here and choose "Mark as submitted".', 'you');

  const unsure = ['Check the portal for additional questions: forms differ between organisations and can change.'];
  if (!platform) unsure.push('We have no verified notes for this application site yet.');
  return { steps, unsure, platform };
}
