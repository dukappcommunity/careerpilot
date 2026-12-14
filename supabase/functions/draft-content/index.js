// Draft cover letters, form answers, application emails and essay outlines. Drafts restate only facts from the profile
// and land in the application as "generated (needs review)": nothing is sent until the user approves the preview.
import { z } from 'zod';
import { HttpError, audit, json, rateLimit, readJson, requireUser, serve } from '../_shared/http.js';
import { draftSchema } from '../_shared/core/schemas.js';
import { clip, wordCount } from '../_shared/core/text.js';
import { LlmUnavailable, LlmOutputError, structured, untrusted } from '../_shared/llm.js';
import { applicationEmail, coverLetter, essayFeedback, formAnswer } from '../_shared/prompts/index.js';
import { prepareApplication } from '../_shared/jobs/applications.js';
import { fetchLive } from '../_shared/jobs/live.js';

const Body = z.object({
  application_id: z.uuid(),
  kind: z.enum(['cover_letter', 'email', 'answer', 'essay_feedback']),
  field_key: z.string().max(80).optional(),
  question: z.string().max(1000).optional(),
  max_words: z.number().int().positive().max(2000).optional(),
  user_draft: z.string().max(20000).optional(),
});

const PROMPTS = { cover_letter: coverLetter, email: applicationEmail, answer: formAnswer, essay_feedback: essayFeedback };

/** Without the LLM: a plain template from the user's own saved cover letter template (no invented content). */
function templateDraft(kind, { opp, profile, answers }) {
  const name = profile?.contact?.name ?? '';
  const tpl = answers.find((a) => a.question_key === 'cover_letter_template')?.answer;
  if (kind === 'email')
    return { subject: `Application: ${opp.title} – ${name}`.trim(), body: `Dear hiring team,\n\nPlease find attached my application for the ${opp.title} position at ${opp.organization}.\n\n${tpl ? `${tpl}\n\n` : ''}Kind regards,\n${name}\n${profile?.contact?.phone ?? ''}`.trim(), facts_used: [], warnings: ['Written from a template. Personalise it before approving.'] };
  if (kind === 'cover_letter' && tpl) return { subject: null, body: tpl.replaceAll('{role}', opp.title).replaceAll('{organization}', opp.organization), facts_used: [], warnings: ['From your saved template.'] };
  return null;
}

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const body = await readJson(req, Body);
  await rateLimit(admin, `draft:${user.id}`, 40, 3600);
  const { data: app } = await admin.from('applications').select('*, opportunity:opportunities(*)').eq('id', body.application_id).single();
  if (!app || app.user_id !== user.id) throw new HttpError(404, 'Application not found');
  const opp = app.opportunity;
  const [{ data: profile }, { data: answers }, { data: links }, { data: consent }] = await Promise.all([
    admin.from('profiles').select('data').eq('user_id', user.id).single(),
    admin.from('answer_bank').select('question_key, answer, is_sensitive').eq('user_id', user.id),
    admin.from('portfolio_links').select('type, url').eq('user_id', user.id).neq('status', 'broken'),
    admin.from('consents').select('granted').eq('user_id', user.id).eq('purpose', 'ai_drafting').maybeSingle(),
  ]);

  // Scholarships: default to outline-and-feedback for essays (many programmes forbid AI-written essays).
  const kind = opp.type === 'scholarship' && body.kind === 'answer' && /essay|statement|motivation|personal/i.test(body.question ?? body.field_key ?? '') ? 'essay_feedback' : body.kind;

  // The listing text comes live from the source (descriptions are not stored); fall back to our summary.
  let listingText = opp.summary ?? '';
  try {
    const live = await fetchLive(admin, { sourceId: opp.source_id, externalId: opp.external_id });
    if (live.listing?.description_md) listingText = live.listing.description_md;
  } catch {
    /* source unavailable: use the summary */
  }

  let draft;
  let meta = null;
  if (consent?.granted) {
    const safeProfile = { ...(profile?.data ?? {}), portfolio_links: links ?? [], saved_answers: (answers ?? []).filter((a) => !a.is_sensitive).map((a) => ({ key: a.question_key, answer: a.answer })) };
    try {
      const res = await structured({
        prompt: PROMPTS[kind],
        schema: draftSchema,
        effort: 'medium',
        track: { admin, userId: user.id },
        content: [{
          type: 'text',
          text: [
            `<profile>\n${JSON.stringify(safeProfile)}\n</profile>`,
            `Listing: ${opp.title} at ${opp.organization} (${opp.type}).`,
            opp.apply_instructions ? `Listing instructions: ${opp.apply_instructions}` : '',
            body.question ? `Question: ${body.question}` : '',
            body.max_words ? `Word limit: ${body.max_words}` : '',
            opp.ai_essay_policy ? `Programme AI policy: ${opp.ai_essay_policy}` : '',
            body.user_draft ? `Applicant's own draft:\n${untrusted('draft', body.user_draft)}` : '',
            untrusted('listing', clip(listingText, 20000)),
          ].filter(Boolean).join('\n\n'),
        }],
      });
      draft = res.data;
      meta = res.meta;
    } catch (e) {
      if (!(e instanceof LlmUnavailable) && !(e instanceof LlmOutputError)) throw e;
    }
  }
  draft ??= templateDraft(kind, { opp, profile: profile?.data, answers: answers ?? [] });
  if (!draft) throw new HttpError(503, consent?.granted ? 'Drafting is not available right now. Write this one yourself.' : 'AI drafting is off. Turn it on in Settings or write this one yourself.');
  if (body.max_words && wordCount(draft.body) > body.max_words) draft.warnings.push(`Over the ${body.max_words}-word limit (${wordCount(draft.body)} words). Shorten it before approving.`);

  // Store as a draft; the readiness check marks it "generated" until the user edits or approves it.
  const drafts = { ...(app.payload?.drafts ?? {}) };
  if (kind === 'email') {
    drafts.email_subject = draft.subject;
    drafts.email_body = draft.body;
  } else drafts[body.field_key ?? kind] = draft.body;
  await admin.from('applications').update({ payload: { ...app.payload, drafts, draft_meta: { ...(app.payload?.draft_meta ?? {}), [body.field_key ?? kind]: { facts_used: draft.facts_used, warnings: draft.warnings, prompt: meta?.prompt ?? 'template' } } } }).eq('id', app.id);
  await audit(admin, { userId: user.id, action: 'draft.created', target: app.id, details: { kind, prompt: meta?.prompt ?? 'template', model: meta?.model ?? null } });
  const readiness = await prepareApplication(admin, app.id);
  return json(req, { draft: { ...draft, kind }, readiness, ai_policy: opp.ai_essay_policy ?? null });
});
