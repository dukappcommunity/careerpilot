// The approval gate's user side. The client sends the hash of the preview it showed; the server recomputes the
// payload and records an approval only if both match exactly (user, timestamp, IP, user agent, payload hash).
import { z } from 'zod';
import { HttpError, audit, clientIp, json, rateLimit, readJson, requireUser, serve } from '../_shared/http.js';
import { reviewActionSchema } from '../_shared/core/schemas.js';
import { payloadHash } from '../_shared/core/approval.js';
import { loadContext, prepareApplication, submitApplication } from '../_shared/jobs/applications.js';

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const body = await readJson(req, reviewActionSchema.extend({ edits: z.record(z.string(), z.any()).optional() }));
  await rateLimit(admin, `review:${user.id}`, 60, 3600);
  const { data: app } = await admin.from('applications').select('id, user_id, status, payload').eq('id', body.application_id).single();
  if (!app || app.user_id !== user.id) throw new HttpError(404, 'Application not found');

  if (body.action === 'save') {
    await admin.from('applications').update({ status: 'saved' }).eq('id', app.id);
    return json(req, { status: 'saved', sent: false });
  }
  if (body.action === 'reject') {
    await admin.from('applications').update({ status: 'withdrawn' }).eq('id', app.id);
    await audit(admin, { userId: user.id, actor: 'user', action: 'application.rejected_by_user', target: app.id });
    return json(req, { status: 'withdrawn', sent: false });
  }

  // approve
  const prep = await prepareApplication(admin, app.id);
  if (!prep.ok) return json(req, { status: prep.status, sent: false, missing: prep.missing }, 409);
  const ctx = await loadContext(admin, app.id);
  const hash = await payloadHash(ctx.app);
  if (!body.payload_hash || body.payload_hash !== hash)
    return json(req, { error: 'The application changed since you reviewed it. Review the updated preview.', status: ctx.app.status, sent: false, code: 'stale_preview' }, 409);

  const { data: approval } = await admin.from('approvals')
    .insert({ application_id: app.id, user_id: user.id, payload_hash: hash, ip: clientIp(req), user_agent: req.headers.get('user-agent')?.slice(0, 300) ?? null })
    .select('id').single();
  await audit(admin, { userId: user.id, actor: 'user', action: 'application.approved', target: app.id, details: { approval_id: approval.id, payload_hash: hash, destination: ctx.app.payload?.destination } });
  const result = await submitApplication(admin, app.id);
  return json(req, { ...result, approval_id: approval.id });
});
