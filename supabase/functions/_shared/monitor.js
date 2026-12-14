// Monitoring helpers: scheduled job durations (against Edge Function limits) and AI token usage (for cost per user).
// Never stores prompts, outputs or personal data: only counts, durations and error messages.

export async function recordRun(admin, fn, startedAt, { items = 0, error = null } = {}) {
  const { error: e } = await admin.from('job_runs').insert({ fn, started_at: new Date(startedAt).toISOString(), duration_ms: Date.now() - startedAt, items, error: error ? String(error).slice(0, 300) : null });
  if (e) console.error('[job_runs]', e.message);
}

/** Wrap a scheduled job so its duration and outcome are recorded even when it throws. */
export async function timed(admin, fn, work) {
  const started = Date.now();
  try {
    const out = await work();
    const items = typeof out === 'object' && out ? Object.values(out).filter((v) => typeof v === 'number').reduce((a, b) => a + b, 0) : 0;
    await recordRun(admin, fn, started, { items });
    return out;
  } catch (e) {
    await recordRun(admin, fn, started, { error: e.message });
    throw e;
  }
}

export async function recordLlmUsage(admin, { userId = null, feature, model, usage }) {
  if (!admin || !usage) return;
  const { error } = await admin.from('llm_usage').insert({
    user_id: userId, feature, model, input_tokens: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), output_tokens: usage.output_tokens ?? 0,
  });
  if (error) console.error('[llm_usage]', error.message);
}
