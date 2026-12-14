import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { applyFeedback } from '@core/scoring.js';
import { supabase, unwrap } from '@/lib/supabase';
import { useAuth } from './useAuth';

const CARD = 'id, type, slug, title, organization, logo_url, category, deadline, posted_at, status, remote_type, employment_type, salary_min, salary_max, salary_currency, salary_period, skills, locations, allowed_timezones, degree_levels, host_country, funding_type';

/** Matches with their listing. minScore 70 = matches; 50–69 = possible matches. */
export function useMatches({ type, minScore = 50, maxScore = 100, state, category, limit = 24 } = {}) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['matches', user?.id, { type, minScore, maxScore, state, category, limit }],
    enabled: !!user,
    queryFn: async () => {
      let q = supabase.from('matches').select(`id, score, reasons, gaps, state, created_at, opportunity:opportunities!inner(${CARD})`)
        .eq('user_id', user.id).gte('score', minScore).lte('score', maxScore).neq('state', 'dismissed')
        .in('opportunity.status', ['open', 'closing_soon', 'unverified']).order('score', { ascending: false }).limit(limit);
      if (type) q = q.eq('opportunity.type', type);
      if (category) q = q.eq('opportunity.category', category);
      if (state) q = q.eq('state', state);
      return unwrap(await q);
    },
  });
}

export function useMatchFor(opportunityId) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['match', user?.id, opportunityId],
    enabled: !!user && !!opportunityId,
    queryFn: async () => unwrap(await supabase.from('matches').select('id, score, breakdown, reasons, gaps, state, weights_version').eq('user_id', user.id).eq('opportunity_id', opportunityId).maybeSingle()),
  });
}

/** Bookmark / seen / dismiss with optimistic updates across every cached match list. */
export function useSetMatchState() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ matchId, opportunity, state, reason, remindAt }) => {
      const patch = { state, ...(reason ? { dismiss_reason: reason } : {}), ...(remindAt ? { remind_at: remindAt } : {}) };
      unwrap(await supabase.from('matches').update(patch).eq('id', matchId));
      if (state === 'dismissed' && reason && opportunity) {
        // "Not relevant" feedback adjusts personal weights / exclusions (bounded).
        const prefs = unwrap(await supabase.from('preferences').select('job, scholarship, personal_weights').eq('user_id', user.id).single());
        const next = applyFeedback(prefs, opportunity, reason);
        unwrap(await supabase.from('preferences').update({ job: next.job, personal_weights: next.personal_weights }).eq('user_id', user.id));
      }
    },
    onMutate: async ({ matchId, state }) => {
      await qc.cancelQueries({ queryKey: ['matches'] });
      const snapshots = qc.getQueriesData({ queryKey: ['matches'] });
      qc.setQueriesData({ queryKey: ['matches'] }, (old) =>
        Array.isArray(old) ? (state === 'dismissed' ? old.filter((m) => m.id !== matchId) : old.map((m) => (m.id === matchId ? { ...m, state } : m))) : old,
      );
      return { snapshots };
    },
    onError: (e, _v, ctx) => {
      ctx?.snapshots?.forEach(([k, v]) => qc.setQueryData(k, v));
      toast.error(e.message);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['search'] });
      qc.invalidateQueries({ queryKey: ['match'] });
      qc.invalidateQueries({ queryKey: ['matches-removed'] });
    },
  });
}

/** Saved opportunities whose listing expired and was removed (kept with a snapshot by the daily cleanup). */
export function useRemovedSaved(type) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['matches-removed', user?.id, type],
    enabled: !!user,
    queryFn: async () =>
      (unwrap(await supabase.from('matches').select('id, score, state, opportunity_snapshot').eq('user_id', user.id).eq('state', 'saved').is('opportunity_id', null)) ?? [])
        .filter((m) => !type || m.opportunity_snapshot?.type === type),
  });
}
