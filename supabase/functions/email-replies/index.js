// Opt-in reply tracking (pg_cron, every 30 min). Reads ONLY the threads CareerPilot started; never lists the inbox.
// Replies are classified and a status change is suggested for the user to confirm.
import { adminClient, json, requireCron, serve } from '../_shared/http.js';
import { accessTokenFor } from '../_shared/mail/mailbox.js';
import { gmail, outlook } from '../_shared/mail/providers.js';
import { replyClassificationSchema } from '../_shared/core/schemas.js';
import { LlmUnavailable, structured, untrusted } from '../_shared/llm.js';
import { replyClassify } from '../_shared/prompts/index.js';
import { recordRun } from '../_shared/monitor.js';

serve(async (req) => {
  requireCron(req);
  const admin = adminClient();
  const started = Date.now();
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  const { data: accounts } = await admin.from('email_accounts').select('*').eq('status', 'connected').eq('reply_tracking', true);
  let found = 0;
  for (const acct of accounts ?? []) {
    const { data: consent } = await admin.from('consents').select('granted').eq('user_id', acct.user_id).eq('purpose', 'reply_tracking').maybeSingle();
    if (!consent?.granted) continue;
    const { data: sent } = await admin.from('email_messages').select('application_id, thread_id').eq('email_account_id', acct.id).eq('direction', 'outbound').eq('status', 'sent').not('thread_id', 'is', null).gte('created_at', since);
    if (!sent?.length) continue;
    let token;
    try {
      token = await accessTokenFor(admin, acct);
    } catch {
      continue;
    }
    for (const s of sent) {
      const { data: known } = await admin.from('email_messages').select('provider_message_id').eq('thread_id', s.thread_id);
      const knownIds = new Set((known ?? []).map((k) => k.provider_message_id));
      let incoming = [];
      if (acct.provider === 'gmail') {
        const t = await gmail.getThread(token, s.thread_id).catch(() => null);
        for (const m of t?.messages ?? []) {
          const from = m.payload?.headers?.find((h) => h.name === 'From')?.value ?? '';
          if (knownIds.has(m.id) || from.toLowerCase().includes(acct.address)) continue;
          incoming.push({ id: m.id, subject: m.payload?.headers?.find((h) => h.name === 'Subject')?.value, text: await gmail.getMessageText(token, m.id).catch(() => m.snippet) });
        }
      } else {
        const t = await outlook.getThread(token, s.thread_id).catch(() => null);
        incoming = (t?.value ?? []).filter((m) => !knownIds.has(m.id) && !(m.from?.emailAddress?.address ?? '').toLowerCase().includes(acct.address)).map((m) => ({ id: m.id, subject: m.subject, text: m.bodyPreview }));
      }
      for (const m of incoming) {
        let cls = { classified_as: 'other', suggested_status: null, summary: 'New reply' };
        try {
          cls = (await structured({ prompt: replyClassify, schema: replyClassificationSchema, effort: 'low', track: { admin, userId: acct.user_id }, content: [{ type: 'text', text: untrusted('email', String(m.text ?? '').slice(0, 8000)) }] })).data;
        } catch (e) {
          if (!(e instanceof LlmUnavailable)) console.error('[classify]', e.message);
        }
        // Store only what the feature needs: subject, a short neutral summary, the classification.
        await admin.from('email_messages').insert({ application_id: s.application_id, user_id: acct.user_id, email_account_id: acct.id, provider_message_id: m.id, thread_id: s.thread_id, direction: 'inbound', status: 'received', subject: m.subject?.slice(0, 250), snippet: cls.summary.slice(0, 300), classified_as: cls.classified_as, suggested_status: cls.suggested_status });
        await admin.from('notifications').upsert(
          ['in_app', 'email'].map((channel) => ({ user_id: acct.user_id, type: 'reply', channel, title: `Reply received: ${m.subject ?? ''}`.slice(0, 200), body: cls.summary, link: `/app/applications/${s.application_id}`, dedupe_key: `reply:${m.id}`, ...(channel === 'in_app' ? { sent_at: new Date().toISOString() } : {}) })),
          { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true },
        );
        found++;
      }
    }
  }
  await recordRun(admin, 'email-replies', started, { items: found });
  return json(req, { replies: found });
});
