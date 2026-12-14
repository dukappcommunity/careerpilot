// Re-score the signed-in user now (after editing profile or preferences). Also queued automatically by triggers.
import { json, rateLimit, requireUser, serve } from '../_shared/http.js';
import { matchUser } from '../_shared/jobs/match.js';

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  await rateLimit(admin, `match:${user.id}`, 6, 3600);
  const out = await matchUser(admin, user.id);
  return json(req, out);
});
