// Time-limited support access: admins can only see a user's documents while the user has an active grant,
// and every viewing is recorded in the user's activity log.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy } from 'lucide-react';
import { toast } from '@/lib/toast';
import { supabase, unwrap } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { fmtDateTime } from '@/lib/format';

export default function SupportAccess() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('');
  const { data: grants } = useQuery({
    queryKey: ['support-grants', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('support_grants').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(10)),
  });
  const grant = useMutation({
    mutationFn: async () => {
      const row = unwrap(await supabase.from('support_grants').insert({ user_id: user.id, reason: reason.trim(), expires_at: new Date(Date.now() + hours * 3600000).toISOString() }).select().single());
      await supabase.rpc('log_action', { p_action: 'support.access_granted', p_target: row.id, p_details: { hours } });
    },
    onSuccess: () => {
      setReason('');
      qc.invalidateQueries({ queryKey: ['support-grants'] });
      toast.success(`Support can see your documents for ${hours} hour${hours === 1 ? '' : 's'}.`);
    },
    onError: (e) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: async (id) => {
      unwrap(await supabase.from('support_grants').update({ revoked_at: new Date().toISOString() }).eq('id', id));
      await supabase.rpc('log_action', { p_action: 'support.access_revoked', p_target: id, p_details: {} });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['support-grants'] }),
  });
  const active = (g) => !g.revoked_at && new Date(g.expires_at) > new Date();
  return (
    <section className="pf-card stack" aria-labelledby="support-h">
      <h2 id="support-h" className="row" style={{ fontSize: 16, gap: 8 }}><LifeBuoy size={18} aria-hidden="true" /> Support access to your documents</h2>
      <p className="small muted">Our team cannot see your documents. If you need help with one, give temporary access here. Every viewing appears in your activity log, and you can revoke access at any time.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (reason.trim().length >= 3) grant.mutate(); else toast.error('Say briefly what you need help with.'); }}>
        <input className="input" style={{ flex: 1, minWidth: 200 }} aria-label="What do you need help with?" placeholder="What do you need help with?" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        <select className="select" style={{ width: 'auto' }} aria-label="For how long" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
          <option value={1}>1 hour</option><option value={24}>24 hours</option><option value={72}>3 days</option>
        </select>
        <button className="btn" disabled={grant.isPending}>Give access</button>
      </form>
      <ul className="list-plain stack-sm">
        {(grants ?? []).map((g) => (
          <li key={g.id} className="spread small">
            <span>{g.reason} · {active(g) ? `until ${fmtDateTime(g.expires_at, user?.time_zone)}` : g.revoked_at ? 'revoked' : 'expired'}</span>
            {active(g) && <button className="btn btn-sm" onClick={() => revoke.mutate(g.id)}>Revoke now</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
