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

  Object.assign(stats, await savedSearchAlerts(admin, users ?? [], prefsBy, now));
  Object.assign(stats, await personalReminders(admin, prefsBy, now));
  Object.assign(stats, await adminAlerts(admin, now));
  stats.emailed = await deliverEmails(admin, users ?? [], prefsBy, now);
  return stats;
}

/** Saved searches: new results since the last alert, hourly (instant), at the digest hour (daily) or Mondays (weekly). */
export async function savedSearchAlerts(admin, users, prefsBy, now = new Date()) {
  const { data: searches } = await admin.from('saved_searches').select('*').neq('alert', 'off');
  let sent = 0;
  for (const s of searches ?? []) {
    const u = users.find((x) => x.id === s.user_id);
    if (!u) continue;
    const prefs = prefsBy.get(u.id) ?? {};
    const h = localHour(u.time_zone, now);
    const digestHour = prefs.notifications?.digest_hour ?? 8;
    const due = s.alert === 'instant' || (s.alert === 'daily' && h === digestHour) || (s.alert === 'weekly' && h === digestHour && localDay(u.time_zone, now) === 'Mon');
    if (!due) continue;
    const since = s.last_alerted_at ?? s.created_at;
    const { data: rows, error } = await admin.rpc('search_opportunities', { p: { ...(s.query ?? {}), type: s.type, first_seen_after: since, limit: 10, offset: 0 } });
    await admin.from('saved_searches').update({ last_alerted_at: now.toISOString() }).eq('id', s.id);
    if (error || !rows?.length) continue;
    await queue(admin, u.id, prefs, {
      type: 'saved_search', title: `${rows.length}${rows.length === 10 ? '+' : ''} new result${rows.length === 1 ? '' : 's'} for "${s.name}"`,
      link: `/app/${s.type === 'job' ? 'jobs' : 'scholarships'}`, dedupe_key: `saved:${s.id}:${now.toISOString().slice(0, 13)}`,
      payload: { items: rows.map((r) => ({ id: r.id, title: r.title, organization: r.organization, deadline: r.deadline, score: r.score ?? '–' })) },
    });
    sent++;
  }
  return { saved_search_alerts: sent };
}

/** "Remind me in 3 days" on matches; follow-up reminders and interviews (24 h ahead) from application notes. */
export async function personalReminders(admin, prefsBy, now = new Date()) {
  let n = 0;
  const { data: due } = await admin.from('matches').select('id, user_id, remind_at, opportunity:opportunities(id, title, organization, status)')
    .lte('remind_at', now.toISOString()).not('remind_at', 'is', null).limit(500);
  for (const m of due ?? []) {
    if (m.opportunity && ['open', 'closing_soon', 'unverified'].includes(m.opportunity.status)) {
      await queue(admin, m.user_id, prefsBy.get(m.user_id), { type: 'reminder', title: `Reminder: ${m.opportunity.title} · ${m.opportunity.organization}`, body: 'You asked us to remind you about this opportunity.', link: `/app/opportunities/${m.opportunity.id}`, dedupe_key: `remind:${m.id}:${m.remind_at}` });
      n++;
    }
    await admin.from('matches').update({ remind_at: null }).eq('id', m.id);
  }
  const soon = new Date(+now + 24 * 3600000).toISOString();
  const { data: notes } = await admin.from('application_notes').select('id, user_id, application_id, kind, body, due_at')
    .is('notified_at', null).not('due_at', 'is', null).lte('due_at', soon).limit(500);
  for (const note of notes ?? []) {
    const isInterview = note.kind === 'interview';
    if (!isInterview && new Date(note.due_at) > now) continue; // follow-ups fire when due; interviews 24 h ahead
    await queue(admin, note.user_id, prefsBy.get(note.user_id), {
      type: 'reminder', title: isInterview ? 'Interview within 24 hours' : 'Follow-up due', body: note.body.slice(0, 300),
      link: `/app/applications/${note.application_id}`, dedupe_key: `note:${note.id}`,
    });
    await admin.from('application_notes').update({ notified_at: now.toISOString() }).eq('id', note.id);
    n++;
  }
  return { reminders: n };
}

/** Admin alerts: submission error rate above 5% (with at least 10 sends in 24 h) and scheduled jobs close to the time limit. */
export async function adminAlerts(admin, now = new Date()) {
  const { data: m } = await admin.rpc('monitoring_summary', { p_days: 1 });
  if (!m) return { admin_alerts: 0 };
  const problems = [];
  const total = (m.submissions_ok ?? 0) + (m.submissions_failed ?? 0);
  if (total >= 10 && m.submission_error_rate > 0.05) problems.push(`Submission error rate ${(m.submission_error_rate * 100).toFixed(1)}% over the last 24 hours (${m.submissions_failed} of ${total}).`);
  for (const j of m.jobs ?? []) if (j.near_timeout > 0 || j.errors > 0) problems.push(`${j.fn}: ${j.near_timeout} run(s) near the time limit, ${j.errors} error(s), longest ${Math.round(j.max_ms / 1000)} s.`);
  if (!problems.length) return { admin_alerts: 0 };
  const { data: admins } = await admin.from('users').select('id').eq('role', 'admin');
  const day = now.toISOString().slice(0, 10);
  for (const a of admins ?? [])
    await admin.from('notifications').upsert(
      ['in_app', 'email'].map((channel) => ({ user_id: a.id, type: 'admin_alert', channel, title: 'CareerPilot needs attention', body: problems.join('\n'), link: '/app/admin', dedupe_key: `admin-alert:${day}`, ...(channel === 'in_app' ? { sent_at: now.toISOString() } : {}) })),
      { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true },
    );
  return { admin_alerts: problems.length };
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
      bodyHtml: items ? listHtml(items.map((i) => ({ title: `${i.title} · ${i.organization}`, href: `${siteUrl()}/app/opportunities/${i.id}`, meta: i.deadline ? `Deadline ${fmtDate(i.deadline, u.time_zone, u.locale)}` : '', badge: typeof i.score === 'number' ? `${i.score}%` : null }))) : '',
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
