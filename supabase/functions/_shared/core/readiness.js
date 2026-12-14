// Readiness check: map every required field and file to profile data / answer bank / documents and list what is missing.
// Fail closed: anything unknown is "missing", never guessed.
import { SENSITIVE_KEYS } from './schemas.js';
import { wordCount } from './text.js';

export const GMAIL_ATTACHMENT_LIMIT = 25 * 1024 * 1024;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+[1-9]\d{6,14}$/;
const URL_RE = /^https?:\/\/[^\s]+\.[^\s]+$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const DOC_ALIASES = {
  cv: 'resume', resume: 'resume', curriculum_vitae: 'resume',
  cover_letter: 'cover_letter', motivation_letter: 'cover_letter',
  transcript: 'transcript', transcripts: 'transcript', academic_transcript: 'transcript',
  recommendation: 'recommendation', recommendation_letter: 'recommendation', reference_letter: 'recommendation',
  passport: 'passport', id: 'passport', language_certificate: 'language_test', ielts: 'language_test', toefl: 'language_test',
  certificate: 'certificate', degree_certificate: 'certificate', diploma: 'certificate',
};

export const docTypeFor = (name = '') => DOC_ALIASES[String(name).toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '')] ?? null;

/** Fields a route needs when the source gives us no form definition. */
export function defaultForm(listing, route) {
  const fields = [
    { key: 'full_name', label: 'Full name', type: 'text', required: true },
    { key: 'email', label: 'Email', type: 'email', required: true },
    { key: 'phone', label: 'Phone', type: 'phone', required: route === 'api' },
    { key: 'resume', label: 'Resume', type: 'file', required: true, doc_type: 'resume', accept: ['pdf', 'docx'], max_bytes: 10485760 },
  ];
  for (const d of listing.required_documents ?? []) {
    const t = docTypeFor(d);
    if (t && t !== 'resume' && !fields.some((f) => f.doc_type === t))
      fields.push({ key: t, label: d.replace(/_/g, ' '), type: 'file', required: true, doc_type: t, accept: ['pdf'] });
    else if (!t) fields.push({ key: d, label: d.replace(/_/g, ' '), type: 'textarea', required: true });
  }
  if (route === 'email') {
    fields.push({ key: 'email_subject', label: 'Subject', type: 'text', required: true, generated: true, max_chars: 250 });
    fields.push({ key: 'email_body', label: 'Email body', type: 'textarea', required: true, generated: true, max_words: 400 });
  }
  return fields;
}

function profileValue(key, profile, user, links) {
  const c = profile?.contact ?? {};
  const byType = (t) => links?.find((l) => l.type === t && l.status !== 'broken')?.url ?? null;
  switch (key) {
    case 'full_name':
    case 'name':
      return c.name ?? user?.full_name ?? null;
    case 'first_name':
      return (c.name ?? user?.full_name ?? '').split(' ')[0] || null;
    case 'last_name': {
      const parts = (c.name ?? user?.full_name ?? '').trim().split(/\s+/);
      return parts.length > 1 ? parts.slice(1).join(' ') : null;
    }
    case 'email':
      return c.email ?? user?.email ?? null;
    case 'phone':
      return c.phone ?? null;
    case 'location':
      return c.location ?? null;
    case 'linkedin':
    case 'linkedin_url':
      return byType('linkedin');
    case 'github':
    case 'github_url':
      return byType('github');
    case 'website':
    case 'portfolio':
    case 'portfolio_url':
      return byType('website') ?? byType('behance') ?? byType('dribbble');
    default:
      return null;
  }
}

function validate(field, value) {
  if (value == null || value === '') return null;
  const v = String(value);
  if (field.type === 'email' && !EMAIL_RE.test(v)) return 'Not a valid email address';
  if (field.type === 'phone' && !PHONE_RE.test(v.replace(/[\s()-]/g, ''))) return 'Phone needs the country code, e.g. +250788123456';
  if (field.type === 'url' && !URL_RE.test(v)) return 'Not a valid link';
  if (field.type === 'date' && !DATE_RE.test(v)) return 'Use YYYY-MM-DD';
  if (field.max_words && wordCount(v) > field.max_words) return `Over the ${field.max_words}-word limit (${wordCount(v)})`;
  if (field.max_chars && v.length > field.max_chars) return `Over the ${field.max_chars}-character limit (${v.length})`;
  return null;
}

const extOf = (name = '', mime = '') =>
  mime === 'application/pdf' ? 'pdf' : mime.includes('wordprocessingml') ? 'docx' : String(name).split('.').pop().toLowerCase();

/**
 * @param {object} p
 * @param {Array} p.form             required fields (defaultForm or from the source)
 * @param {object} p.profile         profiles.data
 * @param {object} p.user            users row
 * @param {Array} p.links            portfolio_links
 * @param {Array} p.answers          answer_bank rows
 * @param {Array} p.documents        documents rows
 * @param {object} p.overrides       { [key]: value | { document_id } } edits made on this application
 * @param {object} p.drafts          { [key]: text } AI drafts awaiting review
 * @param {string} p.resumeDocumentId chosen resume
 * @param {string} p.route           'api' | 'email' | 'manual'
 */
export function readinessCheck({ form, profile, user, links = [], answers = [], documents = [], overrides = {}, drafts = {}, resumeDocumentId, route }) {
  const answerMap = new Map(answers.map((a) => [a.question_key, a]));
  const usableDocs = documents.filter((d) => d.scan_status === 'clean' || d.scan_status === 'pending');
  const fields = [];
  const missing = [];
  let attachmentBytes = 0;

  for (const field of form) {
    const sensitive = field.sensitive || SENSITIVE_KEYS.includes(field.key);
    const override = overrides[field.key];
    let value = null;
    let state = 'missing';
    let source = null;

    if (field.type === 'file') {
      const wanted = override?.document_id ?? (field.doc_type === 'resume' ? resumeDocumentId : null);
      const doc =
        usableDocs.find((d) => d.id === wanted) ??
        usableDocs.find((d) => d.type === field.doc_type && d.is_default) ??
        usableDocs.find((d) => d.type === field.doc_type);
      if (doc) {
        const problems = [];
        if (doc.scan_status !== 'clean') problems.push('The file is still being scanned');
        if (field.accept?.length && !field.accept.includes(extOf(doc.file_name, doc.mime))) problems.push(`Needs ${field.accept.join(' or ').toUpperCase()}`);
        if (field.max_bytes && doc.size_bytes > field.max_bytes) problems.push(`Larger than ${Math.round(field.max_bytes / 1048576)} MB`);
        if (doc.expires_at && new Date(doc.expires_at) < new Date()) problems.push('The document has expired');
        value = { document_id: doc.id, name: doc.file_name, size_bytes: doc.size_bytes, version_label: doc.version_label };
        state = problems.length ? 'invalid' : 'filled';
        source = 'documents';
        if (!problems.length) attachmentBytes += doc.size_bytes;
        if (problems.length) missing.push({ key: field.key, label: field.label, reason: problems.join('; '), fix: { kind: 'document', doc_type: field.doc_type } });
      } else if (field.required) {
        missing.push({ key: field.key, label: field.label, reason: 'No file uploaded', fix: { kind: 'document', doc_type: field.doc_type } });
      }
      fields.push({ ...field, value, state, source });
      continue;
    }

    if (sensitive) {
      // Never auto-filled: the user answers on this application only.
      if (override != null && override !== '') {
        value = override;
        state = 'filled';
        source = 'this_application';
      } else if (field.required) {
        missing.push({ key: field.key, label: field.label, reason: 'Answer this yourself (sensitive question)', fix: { kind: 'answer_here' } });
      }
      fields.push({ ...field, value, state: value ? state : 'missing', source, sensitive: true });
      continue;
    }

    if (override != null && override !== '') {
      value = override;
      state = 'filled';
      source = 'this_application';
    } else if (drafts[field.key]) {
      value = drafts[field.key];
      state = 'generated';
      source = 'ai_draft';
    } else {
      const fromProfile = profileValue(field.key, profile, user, links);
      const fromBank = answerMap.get(field.key);
      if (fromProfile) {
        value = fromProfile;
        state = 'filled';
        source = 'profile';
      } else if (fromBank && fromBank.answer && !fromBank.is_sensitive) {
        value = fromBank.answer;
        state = 'filled';
        source = 'answer_bank';
      }
    }

    const error = validate(field, value);
    if (error) {
      state = 'invalid';
      missing.push({ key: field.key, label: field.label, reason: error, fix: { kind: source === 'profile' ? 'profile' : 'answer_bank', key: field.key } });
    } else if (state === 'missing' && field.required) {
      missing.push({ key: field.key, label: field.label, reason: 'No answer saved', fix: { kind: field.generated ? 'draft' : 'answer_bank', key: field.key } });
    }
    fields.push({ ...field, value, state, source });
  }

  if (route === 'email' && attachmentBytes > GMAIL_ATTACHMENT_LIMIT)
    missing.push({ key: 'attachments', label: 'Attachments', reason: 'Attachments exceed 25 MB in total', fix: { kind: 'document' } });

  const needsReview = fields.filter((f) => f.state === 'generated').map((f) => f.key);
  return { ok: missing.length === 0, fields, missing, needsReview, attachmentBytes };
}

/** Application status after a readiness check. */
export const statusAfterReadiness = (r) => (r.ok ? 'ready_for_review' : 'needs_information');
