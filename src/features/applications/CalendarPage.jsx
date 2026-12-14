// Deadlines calendar (month view in the user's time zone), .ics export and a private calendar feed URL.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { toast } from '@/lib/toast';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { ChevronLeft, ChevronRight, Download, Link2, RefreshCw } from 'lucide-react';
import { buildIcs } from '@core/ics.js';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useApplications } from '@/hooks/useApplications';
import { useMatches } from '@/hooks/useMatches';
import { CopyButton } from '@/components/ui';

const ACTIVE = ['saved', 'needs_information', 'ready_for_review', 'approved', 'send_manually'];

export default function CalendarPage() {
  const { user, reload } = useAuth();
  const tz = user?.time_zone ?? 'Africa/Kigali';
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const { data: apps } = useApplications();
  const { data: saved } = useMatches({ state: 'saved', minScore: 0, limit: 200 });

  const events = useMemo(() => {
    const list = [];
    for (const a of apps ?? []) if (ACTIVE.includes(a.status) && a.opportunity?.deadline) list.push({ id: a.id, title: a.opportunity.title, start: a.opportunity.deadline, category: a.opportunity.category, to: `/app/applications/${a.id}` });
    for (const m of saved ?? []) if (m.opportunity.deadline && !list.some((e) => e.title === m.opportunity.title)) list.push({ id: m.id, title: m.opportunity.title, start: m.opportunity.deadline, category: m.opportunity.category, to: `/app/opportunities/${m.opportunity.id}` });
    return list;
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

  return (
    <div className="stack">
      <div className="spread">
        <h1 className="page-title">Deadlines</h1>
        <div className="row">
          <button className="btn icon-btn" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}><ChevronLeft size={18} /></button>
          <strong aria-live="polite" style={{ minWidth: 140, textAlign: 'center' }}>{format(month, 'MMMM yyyy')}</strong>
          <button className="btn icon-btn" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}><ChevronRight size={18} /></button>
          <button className="btn btn-sm" onClick={exportIcs} disabled={!events.length}><Download size={16} /> Export .ics</button>
        </div>
      </div>
      <p className="small muted">Times shown in {tz}.</p>
      <div className="cal" role="grid" aria-label={`Deadlines in ${format(month, 'MMMM yyyy')}`}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal__head" role="columnheader">{d}</div>)}
        {days.map((d) => {
          const key = format(d, 'yyyy-MM-dd');
          const list = byDay[key] ?? [];
          return (
            <div key={key} className="cal__day" role="gridcell" data-other={!isSameMonth(d, month)} data-today={key === todayKey} aria-label={`${format(d, 'd MMMM')}: ${list.length} deadline${list.length === 1 ? '' : 's'}`}>
              <span className="cal__num">{format(d, 'd')}</span>
              {list.map((e) => <Link key={e.id} to={e.to} className={`cal__event cat-${e.category}`} title={e.title}>{formatInTimeZone(new Date(e.start), tz, 'HH:mm')} {e.title}</Link>)}
            </div>
          );
        })}
      </div>
      {!events.length && <p className="muted">No deadlines yet. Save matches or start applications and their deadlines appear here.</p>}
      <section className="card stack-sm" aria-labelledby="feed-h">
        <h2 id="feed-h" className="row" style={{ fontSize: 17 }}><Link2 size={18} /> Calendar feed</h2>
        <p className="small muted">Add this private link to Google Calendar ("From URL") or Outlook ("Subscribe from web") to keep deadlines in sync. Anyone with the link can see your deadlines; create a new one if it leaks.</p>
        <div className="row"><code style={{ overflowWrap: 'anywhere', flex: 1 }}>{feedUrl}</code><CopyButton text={feedUrl} /><button className="btn btn-sm" onClick={rotate}><RefreshCw size={14} /> New link</button></div>
      </section>
    </div>
  );
}
