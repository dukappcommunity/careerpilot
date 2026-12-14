// Daily: close expired listings, re-check links (robots.txt respected), re-run scam/quality flags.
import { adminClient, json, requireCron, serve } from '../_shared/http.js';
import { verifyBatch } from '../_shared/jobs/verify.js';

serve(async (req) => {
  requireCron(req);
  const admin = adminClient();
  const started = Date.now();
  let checked = 0;
  let more = true;
  while (more && Date.now() - started < 40_000) {
    const r = await verifyBatch(admin, { limit: 25 });
    checked += r.checked;
    more = r.remaining;
  }
  // If listings remain, pg_cron's next daily run continues; an admin can also trigger it again.
  return json(req, { checked, more });
});
