// Run one connector: fetch -> normalize -> enqueue. Called by pg_cron (daily, staggered per source) or by an admin.
import { z } from 'zod';
import { HttpError, json, readJson, requireAdmin, requireCron, serve, adminClient, audit } from '../_shared/http.js';
import { runSource } from '../_shared/jobs/ingest.js';

serve(async (req) => {
  let actor = 'system';
  let adminUser = null;
  try {
    requireCron(req);
  } catch {
    adminUser = (await requireAdmin(req)).user;
    actor = 'admin';
  }
  const { source_id } = await readJson(req, z.object({ source_id: z.uuid() }));
  const admin = adminClient();
  try {
    const out = await runSource(admin, source_id);
    if (adminUser) await audit(admin, { userId: adminUser.id, actor, action: 'source.run', target: source_id, details: out });
    return json(req, out);
  } catch (e) {
    throw new HttpError(502, `Source run failed: ${e.message}`);
  }
});
