// Hourly notifications: daily digests at each user's local hour, deadline reminders (7d/3d/24h), 48h reminders,
// approvals waiting > 24h, expiring documents (30d), weekly summary, then deliver queued email notifications.
// Respects channel settings and quiet hours; every email has an unsubscribe link.
import { layout, listHtml, sendSystemMail } from '../email.js';
import { siteUrl } from '../http.js';

const localHour = (tz, at = new Date()) => {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz }).format(at)) % 24;
  } catch {
    return at.getUTCHours();
  }
};
const localDay = (tz, at = new Date()) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: tz }).format(at);
  } catch {
    return 'Mon';
  }
};
const inQuiet = (q, h) => (q && q.start !== q.end ? (q.start < q.end ? h >= q.start && h < q.end : h >= q.start || h < q.end) : false);
const fmtDate = (d, tz, locale = 'en') => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }).format(new Date(d));
const channelOn = (prefs, type, channel) => prefs?.notifications?.channels?.[type]?.[channel] ?? true;

async function queue(admin, userId, prefs, n) {
  const rows = [];
  if (channelOn(prefs, n.type, 'in_app')) rows.push({ user_id: userId, channel: 'in_app', sent_at: new Date().toISOString(), ...n });
  if (n.email !== false && channelOn(prefs, n.type, 'email')) rows.push({ user_id: userId, channel: 'email', ...n });
  for (const r of rows) delete r.email;
  if (rows.length) await admin.from('notifications').upsert(rows, { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true });
}

export async function runHourly(admin, now = new Date()) {
  const stats = { digests: 0, deadlines: 0, reminders: 0, expiring: 0, weekly: 0, emailed: 0 };
  const { data: users } = await admin.from('users').select('id, email, full_name, time_zone, locale, created_at').is('deleted_at', null);
  const { data: prefsRows } = await admin.from('preferences').select('user_id, match_threshold, notifications');
  const prefsBy = new Map((prefsRows ?? []).map((p) => [p.user_id, p]));

  for (const u of users ?? []) {
    const prefs = prefsBy.get(u.id) ?? {};
    const h = localHour(u.time_zone, now);
    const digestHour = prefs.notifications?.digest_hour ?? 8;

    // 1) Daily digest of new matches above the threshold.
    if (h === digestHour) {
      const { data: fresh } = await admin.from('matches').select('id, score, opportunity:opportunities(id, title, organization, deadline)')
        .eq('user_id', u.id).is('notified_at', null).eq('state', 'new').gte('score', prefs.match_threshold ?? 70).order('score', { ascending: false }).limit(20);
      if (fresh?.length) {
        const day = now.toISOString().slice(0, 10);
        await queue(admin, u.id, prefs, {
          type: 'new_matches', title: `${fresh.length} new match${fresh.length > 1 ? 'es' : ''} for you`, link: '/app', dedupe_key: `digest:${day}`,
          payload: { items: fresh.map((m) => ({ id: m.opportunity.id, title: m.opportunity.title, organization: m.opportunity.organization, score: m.score, deadline: m.opportunity.deadline })) },
        });
        await admin.from('matches').update({ notified_at: now.toISOString() }).in('id', fresh.map((m) => m.id));
        stats.digests++;
      }
    }

    // 2) Weekly summary (Monday, digest hour).
    if (h === digestHour && localDay(u.time_zone, now) === 'Mon' && prefs.notifications?.weekly_summary !== false) {
      const weekAgo = new Date(now - 7 * 86400000).toISOString();
      const [{ count: sent }, { count: replies }] = await Promise.all([
        admin.from('applications').select('*', { count: 'exact', head: true }).eq('user_id', u.id).gte('submitted_at', weekAgo),
        admin.from('email_messages').select('*', { count: 'exact', head: true }).eq('user_id', u.id).eq('direction', 'inbound').gte('created_at', weekAgo),
      ]);
      if (sent || replies) {
        await queue(admin, u.id, prefs, { type: 'weekly_summary', title: 'Your week on CareerPilot', body: `${sent ?? 0} applications sent, ${replies ?? 0} replies (${sent ? Math.round(((replies ?? 0) / sent) * 100) : 0}% response rate).`, link: '/app', dedupe_key: `weekly:${now.toISOString().slice(0, 10)}` });
        stats.weekly++;
      }
    }
  }

  // 3) Deadline reminders: 7 days, 3 days and 24 hours before, for saved / in-progress applications.
  const { data: upcoming } = await admin.from('applications')
    .select('id, user_id, status, opportunity:opportunities!inner(id, title, deadline)')
    .in('status', ['saved', 'needs_information', 'ready_for_review', 'approved', 'send_manually'])
    .gte('opportunity.deadline', now.toISOString()).lte('opportunity.deadline', new Date(+now + 7 * 86400000 + 3600000).toISOString());
  for (const a of upcoming ?? []) {
    const hoursLeft = (new Date(a.opportunity.deadline) - now) / 3600000;
    const mark = hoursLeft <= 24 ? '24h' : hoursLeft <= 72 ? '3d' : hoursLeft <= 168 ? '7d' : null;
    if (!mark) continue;
    const u = (users ?? []).find((x) => x.id === a.user_id);
    if (!u) continue;
    await queue(admin, a.user_id, prefsBy.get(a.user_id), {
      type: 'deadline', title: `${mark === '24h' ? 'Less than 24 hours' : mark === '3d' ? '3 days' : '7 days'} left: ${a.opportunity.title}`,
      body: `Deadline ${fmtDate(a.opportunity.deadline, u.time_zone, u.locale)} (${u.time_zone}).`, link: `/app/applications/${a.id}`, dedupe_key: `deadline:${a.id}:${mark}`,
    });
    stats.deadlines++;
  }

  // 4) Needs information: reminder after 48 hours. Awaiting approval: email when older than 24 hours.
  const { data: stale } = await admin.from('applications').select('id, user_id, status, updated_at, opportunity:opportunities(title)')
    .in('status', ['needs_information', 'ready_for_review']).lte('updated_at', new Date(+now - 24 * 3600000).toISOString());
  for (const a of stale ?? []) {
    const age = (now - new Date(a.updated_at)) / 3600000;
    if (a.status === 'needs_information' && age >= 48)
      await queue(admin, a.user_id, prefsBy.get(a.user_id), { type: 'needs_information', title: `Still missing information: ${a.opportunity.title}`, link: `/app/applications/${a.id}`, dedupe_key: `needs-reminder:${a.id}` });
    if (a.status === 'ready_for_review')
      await queue(admin, a.user_id, prefsBy.get(a.user_id), { type: 'awaiting_approval', title: `Waiting for your approval: ${a.opportunity.title}`, link: `/app/applications/${a.id}/review`, dedupe_key: `review-reminder:${a.id}`, email: true });
    stats.reminders++;
  }

  // 5) Documents expiring in 30 days (language tests, passports).
  const in30 = new Date(+now + 30 * 86400000).toISOString().slice(0, 10);
  const { data: expiring } = await admin.from('documents').select('id, user_id, file_name, type, expires_at').eq('expires_at', in30);
  for (const d of expiring ?? []) {
    await queue(admin, d.user_id, prefsBy.get(d.user_id), { type: 'document_expiring', title: `${d.file_name} expires in 30 days`, link: '/app/profile#documents', dedupe_key: `expiring:${d.id}` });
    stats.expiring++;
  }

  stats.emailed = await deliverEmails(admin, users ?? [], prefsBy, now);
  return stats;
}

/** Send queued email-channel notifications (outside quiet hours). */
export async function deliverEmails(admin, users, prefsBy, now = new Date()) {
  const { data: pending } = await admin.from('notifications').select('*').eq('channel', 'email').is('sent_at', null).lte('scheduled_for', now.toISOString()).limit(200);
  let n = 0;
  for (const p of pending ?? []) {
    const u = users.find((x) => x.id === p.user_id);
    if (!u) continue;
    const prefs = prefsBy.get(u.id);
    const urgent = ['failed', 'needs_information'].includes(p.type) || p.title.startsWith('Less than 24 hours');
    if (!urgent && inQuiet(prefs?.notifications?.quiet_hours, localHour(u.time_zone, now))) continue;
    const unsubscribeUrl = `${siteUrl()}/app/settings/notifications`;
    const items = p.payload?.items;
    const html = layout({
      title: p.title,
      intro: p.body,
      bodyHtml: items ? listHtml(items.map((i) => ({ title: `${i.title} · ${i.organization}`, href: `${siteUrl()}/app/opportunities/${i.id}`, meta: i.deadline ? `Deadline ${fmtDate(i.deadline, u.time_zone, u.locale)}` : '', badge: `${i.score}%` }))) : '',
      cta: p.link ? { label: 'Open CareerPilot', href: `${siteUrl()}${p.link}` } : null,
      unsubscribeUrl,
    });
    try {
      await sendSystemMail({ to: u.email, subject: p.title, html, text: `${p.title}\n\n${p.body ?? ''}\n\n${siteUrl()}${p.link ?? ''}`, unsubscribeUrl });
      await admin.from('notifications').update({ sent_at: new Date().toISOString() }).eq('id', p.id);
      n++;
    } catch (e) {
      console.error('[notify]', e.message);
    }
  }
  return n;
}
