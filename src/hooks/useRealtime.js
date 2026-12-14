import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { supabase } from '@/lib/supabase';
import { showBrowserNotification } from '@/lib/browserNotify';
import { useAuth } from './useAuth';

/**
 * Realtime updates for the signed-in user (Postgres changes respect RLS, so only the user's own rows arrive).
 * Events patch the Query cache instead of refetching everything; toasts while the app is open,
 * browser notifications when the tab is in the background.
 */
export function useRealtime() {
  const qc = useQueryClient();
  const { user, status } = useAuth();

  useEffect(() => {
    if (!user || status !== 'ready') return;
    const channel = supabase
      .channel(`user:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, ({ new: n }) => {
        if (n.channel !== 'in_app') return;
        qc.setQueryData(['notifications', user.id], (old) => [n, ...(old ?? [])].slice(0, 50));
        const kind = ['failed', 'needs_information'].includes(n.type) ? 'warning' : 'info';
        toast[kind](n.title, { description: n.body ?? undefined, action: n.link ? { label: 'Open', onClick: () => window.location.assign(n.link) } : undefined });
        showBrowserNotification(n.title, { body: n.body, link: n.link });
        if (n.type === 'new_matches') {
          qc.invalidateQueries({ queryKey: ['matches'] });
          qc.invalidateQueries({ queryKey: ['dashboard'] });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'applications', filter: `user_id=eq.${user.id}` }, ({ new: a }) => {
        if (!a?.id) return;
        qc.setQueryData(['applications', user.id], (old) => old?.map((x) => (x.id === a.id ? { ...x, status: a.status, submitted_at: a.submitted_at, updated_at: a.updated_at, missing_items: a.missing_items } : x)));
        qc.setQueryData(['application', a.id], (old) => (old ? { ...old, ...a, opportunity: old.opportunity } : old));
        qc.invalidateQueries({ queryKey: ['dashboard'] });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches', filter: `user_id=eq.${user.id}` }, ({ new: m }) => {
        qc.setQueriesData({ queryKey: ['matches'] }, (old) => (Array.isArray(old) ? old.map((x) => (x.id === m.id ? { ...x, score: m.score, reasons: m.reasons, gaps: m.gaps, state: m.state } : x)) : old));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc, user, status]);
}
