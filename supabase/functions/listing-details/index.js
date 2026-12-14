// Live details of one listing (description, availability) straight from its source, for the opportunity page and
// for application history whose listing left our cache. Nothing fetched here is stored, except marking a cached
// listing closed when its source no longer lists it.
import { z } from 'zod';
import { HttpError, json, rateLimit, readJson, requireUser, serve } from '../_shared/http.js';
import { fetchLive } from '../_shared/jobs/live.js';

const Body = z.union([z.object({ opportunity_id: z.uuid() }), z.object({ application_id: z.uuid() })]);

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const body = await readJson(req, Body);
  await rateLimit(admin, `live:${user.id}`, 120, 3600);

  let ref;
  if (body.opportunity_id) {
    const { data: o } = await admin.from('opportunities').select('id, source_id, external_id, source_url, application_url').eq('id', body.opportunity_id).maybeSingle();
    if (!o) throw new HttpError(404, 'This listing is no longer available.');
    ref = { sourceId: o.source_id, externalId: o.external_id, opportunityId: o.id, url: o.application_url ?? o.source_url };
  } else {
    const { data: a } = await admin.from('applications').select('user_id, opportunity_id, source_key, external_id, opportunity_snapshot').eq('id', body.application_id).maybeSingle();
    if (!a || a.user_id !== user.id) throw new HttpError(404, 'Application not found');
    ref = { sourceKey: a.source_key, externalId: a.external_id, opportunityId: a.opportunity_id, url: a.opportunity_snapshot?.application_url ?? a.opportunity_snapshot?.source_url };
  }
  let live;
  try {
    live = await fetchLive(admin, ref);
  } catch {
    live = { available: null, fetched_at: new Date().toISOString(), error: 'The original site did not respond.' };
  }
  const l = live.listing;
  return json(req, {
    available: live.available,
    expired: live.expired ?? false,
    source: live.source ?? null,
    fetched_at: live.fetched_at,
    url: l?.application_url ?? l?.source_url ?? ref.url ?? null,
    description_md: l?.description_md ?? null,
    deadline: l?.deadline ?? null,
    error: live.error ?? null,
  }, 200, { 'Cache-Control': 'private, max-age=900' });
});
