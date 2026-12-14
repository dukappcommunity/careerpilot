import { useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import { notificationSettingsSchema } from '@core/schemas.js';
import { usePreferences, useSavePreferences, useUpdateUser } from '@/hooks/useProfile';
import { useAuth } from '@/hooks/useAuth';
import { canNotify, requestPermission } from '@/lib/browserNotify';
import { LineSkeleton } from '@/components/ui';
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
const ZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Africa/Kigali', 'UTC'];

export default function NotificationSettings({ onSaved }) {
  const { user } = useAuth();
  const { data: prefs, isLoading } = usePreferences();
  const save = useSavePreferences();
  const updateUser = useUpdateUser();
  const [s, setS] = useState(null);
  const [perm, setPerm] = useState(canNotify() ? Notification.permission : 'unsupported');
  useEffect(() => {
    if (prefs) setS(notificationSettingsSchema.parse(prefs.notifications ?? {}));
  }, [prefs]);
  if (isLoading || !s) return <LineSkeleton lines={6} />;
  const ch = (type, channel) => s.channels?.[type]?.[channel] ?? true;
  const setCh = (type, channel, v) => setS({ ...s, channels: { ...s.channels, [type]: { email: ch(type, 'email'), in_app: ch(type, 'in_app'), [channel]: v } } });
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      await save.mutateAsync({ notifications: notificationSettingsSchema.parse(s) });
      onSaved?.();
    }}>
      <div className="form-grid">
        <label className="field"><span className="label">Your time zone</span>
          <select className="select" value={user?.time_zone ?? 'Africa/Kigali'} onChange={(e) => updateUser.mutate({ time_zone: e.target.value })}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>
        </label>
        <label className="field"><span className="label">Language</span>
          <select className="select" value={user?.locale ?? 'en'} onChange={(e) => { updateUser.mutate({ locale: e.target.value }); setLocale(e.target.value); }}>{LOCALES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select>
        </label>
        <label className="field"><span className="label">Currency for pay</span>
          <input className="input" maxLength={3} defaultValue={user?.currency ?? 'USD'} onBlur={(e) => /^[A-Z]{3}$/i.test(e.target.value) && updateUser.mutate({ currency: e.target.value.toUpperCase() })} />
        </label>
        <label className="field"><span className="label">Daily digest time</span>
          <select className="select" value={s.digest_hour} onChange={(e) => setS({ ...s, digest_hour: Number(e.target.value) })}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
        </label>
        <label className="field"><span className="label">Quiet hours from</span>
          <select className="select" value={s.quiet_hours.start} onChange={(e) => setS({ ...s, quiet_hours: { ...s.quiet_hours, start: Number(e.target.value) } })}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
        </label>
        <label className="field"><span className="label">until</span>
          <select className="select" value={s.quiet_hours.end} onChange={(e) => setS({ ...s, quiet_hours: { ...s.quiet_hours, end: Number(e.target.value) } })}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
        </label>
      </div>
      <label className="checkbox"><input type="checkbox" checked={s.instant_90} onChange={(e) => setS({ ...s, instant_90: e.target.checked })} /> Email me straight away about 90+ matches</label>
      <div style={{ overflowX: 'auto' }}>
        <table className="table">
          <thead><tr><th>Event</th><th>Email</th><th>In the app</th></tr></thead>
          <tbody>
            {EVENTS.map(([k, label, timing]) => (
              <tr key={k}>
                <td>{label}<div className="small muted">{timing}</div></td>
                <td><input type="checkbox" aria-label={`${label}: email`} checked={ch(k, 'email')} onChange={(e) => setCh(k, 'email', e.target.checked)} /></td>
                <td><input type="checkbox" aria-label={`${label}: in the app`} checked={ch(k, 'in_app')} onChange={(e) => setCh(k, 'in_app', e.target.checked)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <span className="small">Browser notifications while CareerPilot is open in a background tab: <strong>{perm}</strong></span>
        {perm === 'default' && <button type="button" className="btn btn-sm" onClick={async () => setPerm(await requestPermission())}>Allow</button>}
      </div>
      <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => toast.dismiss()}>Save notification settings</button>
    </form>
  );
}
