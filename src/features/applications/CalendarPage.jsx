// Deadlines calendar (month view in the user's time zone), .ics export and a private calendar feed URL.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { toast } from '@/lib/toast';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Download, Link2, List, RefreshCw } from 'lucide-react';
import { buildIcs } from '@core/ics.js';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useApplications } from '@/hooks/useApplications';
import { useMatches } from '@/hooks/useMatches';
import { CopyButton } from '@/components/ui';

const ACTIVE = ['saved', 'needs_information', 'ready_for_review', 'approved', 'send_manually'];
const DAY = 86400000;

/** Countdown chip: amber within 7 days, red within 3, struck through once passed. */
function Countdown({ start }) {
  const days = Math.ceil((new Date(start) - Date.now()) / DAY);
  const tone = days < 0 ? 'past' : days <= 3 ? 'urgent' : days <= 7 ? 'soon' : '';
  return <span className={`app-chip app-chip--${tone}`}>{days < 0 ? 'Passed' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days`}</span>;
}

export default function CalendarPage() {
  const { user, reload } = useAuth();
  const tz = user?.time_zone ?? 'Africa/Kigali';
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [view, setView] = useState('month');
  const { data: apps } = useApplications();
  const { data: saved } = useMatches({ state: 'saved', minScore: 0, limit: 200 });

  const events = useMemo(() => {
    const list = [];
    for (const a of apps ?? []) if (ACTIVE.includes(a.status) && a.opportunity?.deadline) list.push({ id: a.id, title: a.opportunity.title, org: a.opportunity.organization, kind: 'Application', start: a.opportunity.deadline, category: a.opportunity.category, to: `/app/applications/${a.id}` });
    for (const m of saved ?? []) if (m.opportunity.deadline && !list.some((e) => e.title === m.opportunity.title)) list.push({ id: m.id, title: m.opportunity.title, org: m.opportunity.organization, kind: 'Saved', start: m.opportunity.deadline, category: m.opportunity.category, to: `/app/opportunities/${m.opportunity.id}` });
    return list.sort((x, y) => new Date(x.start) - new Date(y.start));
  }, [apps, saved]);

  const byDay = useMemo(() => {
    const map = {};
    for (const e of events) (map[formatInTimeZone(new Date(e.start), tz, 'yyyy-MM-dd')] ??= []).push(e);
    return map;
  }, [events, tz]);

  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const todayKey = formatInTimeZone(new Date(), tz, 'yyyy-MM-dd');
  const feedUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/calendar-feed?token=${user?.calendar_token ?? ''}`;

  const exportIcs = () => {
    const blob = new Blob([buildIcs(events.map((e) => ({ ...e, url: `${window.location.origin}${e.to}` })))], { type: 'text/calendar' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'careerpilot-deadlines.ics' });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const rotate = async () => {
    await supabase.rpc('rotate_calendar_token');
    await reload();
    toast.success('New feed link created. The old one stops working.');
  };

  const upcoming = events.filter((e) => new Date(e.start) >= new Date(Date.now() - DAY));
  const soon = upcoming.filter((e) => new Date(e.start) - Date.now() <= 7 * DAY).length;
  const groups = upcoming.reduce((acc, e) => { const k = formatInTimeZone(new Date(e.start), tz, 'MMMM yyyy'); (acc[k] ??= []).push(e); return acc; }, {});
  const webcal = feedUrl.replace(/^https?:/, 'webcal:');
  const isThisMonth = isSameMonth(month, new Date());

  return (
    <div className="stack">
      <header className="spread" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1 className="page-title">Deadlines</h1>
          <p className="muted">{upcoming.length ? `${upcoming.length} upcoming${soon ? ` · ${soon} in the next 7 days` : ''}` : 'Nothing coming up'} · times in {tz}</p>
        </div>
        <div className="row">
          <div className="segmented" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}><CalendarDays size={16} aria-hidden="true" /> Month</button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} aria-hidden="true" /> List</button>
          </div>
          <button className="btn btn-sm" onClick={exportIcs} disabled={!events.length}><Download size={16} aria-hidden="true" /> Export .ics</button>
        </div>
      </header>

      <div className="stack">
        <div className="stack">
          {view === 'month' ? (
            <section className="dash-card cal-card" aria-label="Month">
              <div className="cal-nav">
                <button className="btn icon-btn btn-sm" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}><ChevronLeft size={18} /></button>
                <strong aria-live="polite" className="cal-nav__label">{format(month, 'MMMM yyyy')}</strong>
                <button className="btn icon-btn btn-sm" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}><ChevronRight size={18} /></button>
                {!isThisMonth && <button className="btn btn-sm" onClick={() => setMonth(startOfMonth(new Date()))}>Today</button>}
              </div>
              <div className="cal" role="grid" aria-label={`Deadlines in ${format(month, 'MMMM yyyy')}`}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal__head" role="columnheader">{d}</div>)}
                {days.map((d) => {
                  const key = format(d, 'yyyy-MM-dd');
                  const list = byDay[key] ?? [];
                  return (
                    <div key={key} className="cal__day" role="gridcell" data-other={!isSameMonth(d, month)} data-today={key === todayKey} data-has={list.length > 0} aria-label={`${format(d, 'd MMMM')}: ${list.length} deadline${list.length === 1 ? '' : 's'}`}>
                      <span className="cal__num">{format(d, 'd')}</span>
                      {list.map((e) => <Link key={e.id} to={e.to} className={`cal__event cat-${e.category}`} title={`${e.title} · ${e.org ?? ''}`}><span className="cal__time">{formatInTimeZone(new Date(e.start), tz, 'HH:mm')}</span> {e.title}</Link>)}
                      {list.length > 0 && <span className="cal__dots" aria-hidden="true">{list.slice(0, 3).map((e) => <i key={e.id} className={`cat-${e.category}`} />)}</span>}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="dash-card" aria-label="All upcoming deadlines">
              {Object.keys(groups).length ? Object.entries(groups).map(([m, list]) => (
                <div key={m} className="stack-sm">
                  <h2 className="pf-card__title">{m}</h2>
                  <ul className="list-plain stack-sm">
                    {list.map((e) => (
                      <li key={e.id}>
                        <Link to={e.to} className="cal-agenda">
                          <span className="cal-agenda__date"><strong>{formatInTimeZone(new Date(e.start), tz, 'd')}</strong><span>{formatInTimeZone(new Date(e.start), tz, 'EEE')}</span></span>
                          <span className={`cal-agenda__bar cat-${e.category}`} aria-hidden="true" />
                          <span style={{ minWidth: 0, flex: 1 }}><strong className="cal-agenda__title">{e.title}</strong><span className="hint" style={{ display: 'block' }}>{e.org} · {e.kind} · {formatInTimeZone(new Date(e.start), tz, 'HH:mm')}</span></span>
                          <Countdown start={e.start} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )) : <p className="hint">No upcoming deadlines.</p>}
            </section>
          )}
          {!events.length && <p className="link-empty">No deadlines yet. Save matches or start applications and their deadlines appear here.</p>}
        </div>

        <div className="cal-bottom">
          <section className="dash-card" aria-labelledby="soon-h">
            <h2 id="soon-h" className="pf-card__title">Coming up</h2>
            {upcoming.length ? (
              <ul className="list-plain stack-sm">
                {upcoming.slice(0, 6).map((e) => (
                  <li key={e.id}>
                    <Link to={e.to} className="cal-soon">
                      <span className={`cal-agenda__bar cat-${e.category}`} aria-hidden="true" />
                      <span style={{ minWidth: 0, flex: 1 }}><strong className="cal-agenda__title">{e.title}</strong><span className="hint" style={{ display: 'block' }}>{formatInTimeZone(new Date(e.start), tz, 'EEE d MMM, HH:mm')}</span></span>
                      <Countdown start={e.start} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="hint">Nothing due. Deadlines from saved matches and applications show here.</p>}
          </section>
          <section className="dash-card" aria-labelledby="feed-h">
            <h2 id="feed-h" className="row" style={{ fontSize: 16, gap: 8 }}><Link2 size={18} aria-hidden="true" /> Sync with your calendar</h2>
            <p className="hint">Add this private link to Google Calendar ("From URL") or Outlook ("Subscribe from web"). Anyone with the link can see your deadlines; make a new one if it leaks.</p>
            <code className="cal-feed">{feedUrl}</code>
            <div className="row" style={{ gap: 6 }}>
              <a className="btn btn-sm btn-primary" href={webcal}><CalendarPlus size={14} aria-hidden="true" /> Subscribe</a>
              <CopyButton text={feedUrl} />
              <button className="btn btn-sm" onClick={rotate}><RefreshCw size={14} aria-hidden="true" /> New link</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
