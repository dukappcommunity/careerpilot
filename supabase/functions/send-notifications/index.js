// Hourly (pg_cron): digests at each user's chosen local time, reminders, then email delivery.
import { adminClient, json, requireCron, serve } from '../_shared/http.js';
import { runHourly } from '../_shared/jobs/notify.js';
import { timed } from '../_shared/monitor.js';

serve(async (req) => {
  requireCron(req);
  const admin = adminClient();
  return json(req, await timed(admin, 'send-notifications', () => runHourly(admin)));
});
