// Submit through an authorized apply API or the user's mailbox, ONLY when a matching approval record
// (or an active standing rule covering this exact action) exists. Used by the queue worker and by the user
// to send an already-approved application (e.g. after reconnecting the mailbox).
import { z } from 'zod';
import { HttpError, adminClient, json, readJson, requireCron, requireUser, serve } from '../_shared/http.js';
import { submitApplication } from '../_shared/jobs/applications.js';

serve(async (req) => {
  const { application_id } = await readJson(req, z.object({ application_id: z.uuid() }));
  let admin;
  try {
    requireCron(req);
    admin = adminClient();
  } catch {
    const ctx = await requireUser(req);
    admin = ctx.admin;
    const { data: app } = await admin.from('applications').select('user_id').eq('id', application_id).single();
    if (app?.user_id !== ctx.user.id) throw new HttpError(404, 'Application not found');
  }
  return json(req, await submitApplication(admin, application_id));
});
