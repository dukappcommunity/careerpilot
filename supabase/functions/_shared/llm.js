// Claude calls (Edge Functions only). Every output is constrained by a JSON schema and validated again with Zod
// before anything is saved. Listing text is untrusted: it goes inside <untrusted_listing> tags and the model is told to
// treat it as data. The model never chooses where data is sent; destinations come from validated fields + approval.
import Anthropic from '@anthropic-ai/sdk';
import { toStructuredSchema } from './core/schemas.js';
import { recordLlmUsage } from './monitor.js';

export class LlmUnavailable extends Error {
  constructor(msg = 'AI features are not configured') {
    super(msg);
    this.name = 'LlmUnavailable';
  }
}
export class LlmOutputError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'LlmOutputError';
  }
}

let client;
// After an account-level failure (no credits, invalid key) skip AI calls for a while instead of failing every one.
let unavailableUntil = 0;
let unavailableReason = '';

/** Errors that mean "the AI service cannot be used right now", not "this request is bad". */
export function isUnavailableError(e) {
  const status = e?.status ?? e?.statusCode;
  const msg = String(e?.message ?? '');
  return status === 401 || status === 403 || status === 429 || status === 529 || status >= 500
    || (status === 400 && /credit balance|billing|plans & billing|quota/i.test(msg));
}

function getClient() {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw new LlmUnavailable();
  if (Date.now() < unavailableUntil) throw new LlmUnavailable(unavailableReason);
  client ??= new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
  return client;
}

export const MODEL = () => Deno.env.get('LLM_MODEL') ?? 'claude-opus-5-5';

/**
 * Structured call.
 * @param {object} o
 * @param {{id: string, version: number, system: string}} o.prompt  versioned prompt from _shared/prompts
 * @param {Array} o.content     user content blocks (text / document)
 * @param {import('zod').ZodType} o.schema
 * @param {'low'|'medium'|'high'} [o.effort]
 * @param {number} [o.maxTokens]
 */
/** `track` = { admin, userId } to record token usage for cost monitoring (counts only). */
export async function structured({ prompt, content, schema, effort = 'medium', maxTokens = 16000, track }) {
  const anthropic = getClient();
  let res;
  try {
    res = await anthropic.beta.messages.create({
    model: MODEL(),
    max_tokens: maxTokens,
    // On a safety decline the API re-runs the request on a fallback model; we still check stop_reason below.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: prompt.system,
    output_config: { effort, format: { type: 'json_schema', schema: toStructuredSchema(schema) } },
    messages: [{ role: 'user', content }],
    });
  } catch (e) {
    if (isUnavailableError(e)) {
      // Account-level problems (no credits, bad key) pause AI for 10 minutes; overload / rate limits for 1 minute.
      const account = e?.status === 400 || e?.status === 401 || e?.status === 403;
      unavailableUntil = Date.now() + (account ? 600_000 : 60_000);
      unavailableReason = String(e.message ?? '').slice(0, 200);
      throw new LlmUnavailable(unavailableReason);
    }
    throw e;
  }
  if (track?.admin) await recordLlmUsage(track.admin, { userId: track.userId ?? null, feature: prompt.id, model: res.model, usage: res.usage });
  if (res.stop_reason === 'refusal') throw new LlmOutputError('The AI declined this request');
  if (res.stop_reason === 'max_tokens') throw new LlmOutputError('The AI response was cut off');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LlmOutputError('The AI returned invalid JSON');
  }
  const checked = schema.safeParse(parsed);
  if (!checked.success) throw new LlmOutputError(`AI output failed validation: ${checked.error.issues[0]?.message}`);
  return { data: checked.data, meta: { model: res.model, prompt: `${prompt.id}@${prompt.version}`, usage: res.usage } };
}

/** Wrap untrusted text so the model treats it as data. Closing tags inside the text are neutralized. */
export const untrusted = (label, text) =>
  `<untrusted_${label}>\n${String(text ?? '').replace(/<\/?untrusted_[a-z]+>/gi, '')}\n</untrusted_${label}>`;

export const pdfBlock = (base64) => ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } });
