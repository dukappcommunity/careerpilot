import { useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import { notificationSettingsSchema } from '@core/schemas.js';
import { usePreferences, useSavePreferences, useUpdateUser } from '@/hooks/useProfile';
import { useAuth } from '@/hooks/useAuth';
import { canNotify, requestPermission } from '@/lib/browserNotify';
import { LineSkeleton } from '@/components/ui';
import { Bell, BellRing, Briefcase, CalendarClock, Clock, Globe, Mail, MonitorSmartphone, Moon, Sparkles } from 'lucide-react';
import { Group, Toggle } from './FormParts';
import { LOCALES, setLocale } from '@/i18n';

const EVENTS = [
  ['new_matches', 'New matches above your threshold', 'Daily digest at your chosen time'],
  ['needs_information', 'Application needs information', 'Right away, then a reminder after 48 hours'],
  ['awaiting_approval', 'Application waiting for your approval', 'In the app; email if older than 24 hours'],
  ['deadline', 'Deadlines approaching', '7 days, 3 days and 24 hours before'],
  ['submitted', 'Application submitted', 'Right away'],
  ['failed', 'Sending failed', 'Right away'],
  ['reply', 'Reply received', 'Right away'],
  ['document_expiring', 'Document expiring', '30 days before'],
  ['weekly_summary', 'Weekly summary', 'Mondays'],
];
const EVENT_GROUPS = [
  [Sparkles, 'sky', 'Matches', ['new_matches', 'weekly_summary']],
  [Briefcase, 'peach', 'Applications', ['awaiting_approval', 'needs_information', 'submitted', 'failed', 'reply']],
  [CalendarClock, 'lavender', 'Reminders', ['deadline', 'document_expiring']],
];
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const ZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Africa/Kigali', 'UTC'];

/** Email / in-app switch for one event (a pressed-state button with a clear label for screen readers). */
function Channel({ on, icon: Icon, label, onChange }) {
  return (
    <button type="button" className="chan" aria-pressed={on} aria-label={label} onClick={() => onChange(!on)}>
      <Icon size={15} aria-hidden="true" />
    </button>
  );
}

export default function NotificationSettings({ onSaved, submitLabel = 'Save notification settings' }) {
  const { user } = useAuth();
  const { data: prefs, isLoading } = usePreferences();
  const save = useSavePreferences();
  const updateUser = useUpdateUser();
  const [s, setS] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [perm, setPerm] = useState(canNotify() ? Notification.permission : 'unsupported');
  useEffect(() => {
    if (prefs) setS(notificationSettingsSchema.parse(prefs.notifications ?? {}));
  }, [prefs]);
  if (isLoading || !s) return <LineSkeleton lines={6} />;
  const set = (next) => { setS(next); setDirty(true); };
  const ch = (type, channel) => s.channels?.[type]?.[channel] ?? true;
  const setCh = (type, channel, v) => set({ ...s, channels: { ...s.channels, [type]: { email: ch(type, 'email'), in_app: ch(type, 'in_app'), [channel]: v } } });
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const byKey = Object.fromEntries(EVENTS.map((e) => [e[0], e]));
  const hourSelect = (id, value, onChange, label) => (
    <select id={id} className="select" aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>{hours.map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select>
  );
  const permText = { granted: 'On', denied: 'Blocked in your browser settings', default: 'Off', unsupported: 'Not supported by this browser' }[perm] ?? perm;
  return (
    <form className="stack pf" onSubmit={async (e) => {
      e.preventDefault();
      toast.dismiss();
      await save.mutateAsync({ notifications: notificationSettingsSchema.parse(s) });
      setDirty(false);
      if (!onSaved) toast.success('Notification settings saved.');
      onSaved?.();
    }}>
      <div className="pf-card stack">
        <h2 className="pf-card__title">Timing</h2>
        <Group icon={Clock} tone="mint" title="Daily digest" hint="One email with your new matches, at a time that suits you.">
          <div className="pf-pay">
            <label className="field"><span className="label">Send it at</span>{hourSelect('n-digest', s.digest_hour, (v) => set({ ...s, digest_hour: v }), 'Daily digest time')}</label>
          </div>
          <Toggle label="Email me straight away about 90+ matches" hint="Great fits don't wait for the digest." checked={s.instant_90} onChange={(e) => set({ ...s, instant_90: e.target.checked })} />
        </Group>
        <Group icon={Moon} tone="lavender" title="Quiet hours" hint="No emails or alerts in this window; they wait until it ends.">
          <div className="n-quiet">
            <label className="field"><span className="label">From</span>{hourSelect('n-quiet-from', s.quiet_hours.start, (v) => set({ ...s, quiet_hours: { ...s.quiet_hours, start: v } }), 'Quiet hours from')}</label>
            <span className="n-quiet__dash" aria-hidden="true">→</span>
            <label className="field"><span className="label">Until</span>{hourSelect('n-quiet-to', s.quiet_hours.end, (v) => set({ ...s, quiet_hours: { ...s.quiet_hours, end: v } }), 'Quiet hours until')}</label>
          </div>
        </Group>
        <Group icon={Globe} tone="sky" title="Your region" hint="Used for times, dates and pay. Saved as you change them.">
          <div className="form-grid">
            <label className="field"><span className="label">Time zone</span>
              <select className="select" value={user?.time_zone ?? 'Africa/Kigali'} onChange={(e) => updateUser.mutate({ time_zone: e.target.value })}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>
            </label>
            <label className="field"><span className="label">Language</span>
              <select className="select" value={user?.locale ?? 'en'} onChange={(e) => { updateUser.mutate({ locale: e.target.value }); setLocale(e.target.value); }}>{LOCALES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select>
            </label>
            <label className="field"><span className="label">Currency for pay</span>
              <input className="input" maxLength={3} defaultValue={user?.currency ?? 'USD'} onBlur={(e) => /^[A-Z]{3}$/i.test(e.target.value) && updateUser.mutate({ currency: e.target.value.toUpperCase() })} />
            </label>
          </div>
        </Group>
      </div>

      <div className="pf-card stack">
        <div className="spread">
          <h2 className="pf-card__title">What we tell you about</h2>
          <div className="n-legend small muted" aria-hidden="true"><span><Mail size={14} /> Email</span><span><Bell size={14} /> In the app</span></div>
        </div>
        {EVENT_GROUPS.map(([Icon, tone, title, keys]) => (
          <Group key={title} icon={Icon} tone={tone} title={title}>
            <ul className="n-events">
              {keys.map((k) => {
                const [, label, timing] = byKey[k];
                return (
                  <li key={k} className="n-event">
                    <div style={{ minWidth: 0 }}><div className="pf-toggle__label">{label}</div><div className="hint">{timing}</div></div>
                    <div className="n-event__chans">
                      <Channel on={ch(k, 'email')} icon={Mail} label={`${label}: email`} onChange={(v) => setCh(k, 'email', v)} />
                      <Channel on={ch(k, 'in_app')} icon={Bell} label={`${label}: in the app`} onChange={(v) => setCh(k, 'in_app', v)} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Group>
        ))}
        <Group icon={MonitorSmartphone} tone="slate" title="Browser alerts" hint="While CareerPilot is open in a background tab.">
          <div className="pf-toggle" style={{ cursor: 'default' }}>
            <span><span className="pf-toggle__label">Browser notifications</span><span className="hint" style={{ display: 'block' }}>{permText}</span></span>
            {perm === 'default' && <button type="button" className="btn btn-sm" onClick={async () => setPerm(await requestPermission())}><BellRing size={15} aria-hidden="true" /> Allow</button>}
          </div>
        </Group>
      </div>

      <div className="pe-bar">
        <div className="pe-bar__progress"><span className="small">{dirty ? 'You have unsaved changes.' : 'Change these at any time in Settings.'}</span></div>
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );
}
