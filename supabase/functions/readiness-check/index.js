// Start (or refresh) an application: choose the route, map every required field and file, list what is missing.
import { z } from 'zod';
import { HttpError, json, rateLimit, readJson, requireUser, serve, audit } from '../_shared/http.js';
import { prepareApplication, createMailboxDraft } from '../_shared/jobs/applications.js';

const Body = z.union([
  z.object({ opportunity_id: z.uuid(), resume_document_id: z.uuid().optional() }),
  z.object({ application_id: z.uuid() }),
]);

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const body = await readJson(req, Body);
  await rateLimit(admin, `ready:${user.id}`, 60, 3600);

  let appId = body.application_id;
  if (!appId) {
    const { data: opp } = await admin.from('opportunities').select('id, status').eq('id', body.opportunity_id).single();
    if (!opp || !['open', 'closing_soon', 'unverified'].includes(opp.status)) throw new HttpError(400, 'This listing is not open');
    const { data: match } = await admin.from('matches').select('id').eq('user_id', user.id).eq('opportunity_id', opp.id).maybeSingle();
    const { data: app, error } = await admin.from('applications')
      .upsert({ user_id: user.id, opportunity_id: opp.id, match_id: match?.id ?? null, status: 'saved', ...(body.resume_document_id ? { resume_document_id: body.resume_document_id } : {}) }, { onConflict: 'user_id,opportunity_id', ignoreDuplicates: false })
      .select('id').single();
    if (error) throw new HttpError(400, error.message);
    appId = app.id;
    await audit(admin, { userId: user.id, actor: 'user', action: 'application.started', target: appId });
  } else {
    const { data: app } = await admin.from('applications').select('user_id').eq('id', appId).single();
    if (app?.user_id !== user.id) throw new HttpError(404, 'Application not found');
  }
  const result = await prepareApplication(admin, appId);
  if (result.status === 'ready_for_review') await createMailboxDraft(admin, appId);
  return json(req, { application_id: appId, ...result });
});
