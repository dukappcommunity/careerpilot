// Queue worker, every minute (pg_cron). Small batches per queue within a ~45 s budget. Supabase Free plan:
// 150 s wall clock and 2 s CPU per request; the work here is mostly waiting on the database, which does not count as CPU.
// Messages that keep failing (read 5+ times) are dropped and reported in the run log instead of retried forever.
import { adminClient, json, requireCron, serve } from '../_shared/http.js';
import { processListing } from '../_shared/jobs/ingest.js';
import { matchListing, matchUser, loadRates } from '../_shared/jobs/match.js';
import { submitApplication } from '../_shared/jobs/applications.js';
import { recordRun } from '../_shared/monitor.js';

const BUDGET_MS = 45_000;

serve(async (req) => {
  requireCron(req);
  const admin = adminClient();
  const started = Date.now();
  const left = () => BUDGET_MS - (Date.now() - started);
  const stats = { ingest: 0, match: 0, submit: 0, failed: 0 };
  const rates = await loadRates(admin);

  async function drain(queue, qty, vt, handle) {
    while (left() > 5000) {
      const { data: msgs, error } = await admin.rpc('dequeue', { p_queue: queue, p_vt: vt, p_qty: qty });
      if (error || !msgs?.length) return;
      for (const m of msgs) {
        if (left() < 3000) return;
        if (m.read_ct > 5) {
          await admin.rpc('ack', { p_queue: queue, p_msg_id: m.msg_id });
          if (m.message.run_id) await admin.rpc('add_run_error', { p_run: m.message.run_id, p_error: { stage: queue, message: 'gave up after 5 attempts' } });
          stats.failed++;
          continue;
        }
        try {
          await handle(m.message);
          await admin.rpc('ack', { p_queue: queue, p_msg_id: m.msg_id });
          stats[queue]++;
        } catch (e) {
          console.error(`[${queue}]`, e.message); // message becomes visible again after vt and is retried
          if (m.message.run_id) await admin.rpc('add_run_error', { p_run: m.message.run_id, p_error: { stage: queue, message: String(e.message).slice(0, 300) } });
        }
      }
    }
  }

  // Submissions first (time-sensitive), then ingestion, then matching (deduped per user within the batch).
  await drain('submit', 3, 120, (m) => submitApplication(admin, m.application_id, { attempt: m.attempt ?? 0 }));
  await drain('ingest', 5, 120, (m) => processListing(admin, m));
  const seenUsers = new Set();
  await drain('match', 10, 120, async (m) => {
    if (m.kind === 'user') {
      if (seenUsers.has(m.user_id)) return;
      seenUsers.add(m.user_id);
      await matchUser(admin, m.user_id, { rates });
    } else if (m.kind === 'listing') await matchListing(admin, m.opportunity_id, { rates, offset: m.offset ?? 0 });
  });
  await recordRun(admin, 'process-queue', started, { items: stats.ingest + stats.match + stats.submit, error: stats.failed ? `${stats.failed} message(s) dropped after 5 attempts` : null });
  return json(req, { ...stats, ms: Date.now() - started });
});
