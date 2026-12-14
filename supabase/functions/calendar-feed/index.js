// Private .ics feed of deadlines for saved and in-progress applications: /functions/v1/calendar-feed?token=<calendar_token>
import { adminClient } from '../_shared/http.js';
import { buildIcs } from '../_shared/core/ics.js';

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response('Not found', { status: 404 });
  const admin = adminClient();
  const { data: user } = await admin.from('users').select('id').eq('calendar_token', token).is('deleted_at', null).maybeSingle();
  if (!user) return new Response('Not found', { status: 404 });
  const { data: apps } = await admin.from('applications').select('id, status, opportunity:opportunities(id, title, organization, deadline, slug, type)')
    .eq('user_id', user.id).in('status', ['saved', 'needs_information', 'ready_for_review', 'approved', 'send_manually']);
  const site = Deno.env.get('SITE_URL') ?? '';
  const ics = buildIcs((apps ?? []).filter((a) => a.opportunity?.deadline).map((a) => ({
    id: a.id, title: `${a.opportunity.title} (${a.opportunity.organization})`, start: a.opportunity.deadline, url: `${site}/app/applications/${a.id}`,
  })));
  return new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900' } });
});
