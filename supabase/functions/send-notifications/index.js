// Hourly (pg_cron): digests at each user's chosen local time, reminders, then email delivery.
import { adminClient, json, requireCron, serve } from '../_shared/http.js';
import { runHourly } from '../_shared/jobs/notify.js';

serve(async (req) => {
  requireCron(req);
  return json(req, await runHourly(adminClient()));
});
