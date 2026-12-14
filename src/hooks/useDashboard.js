import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { supabase, unwrap } from '@/lib/supabase';
import { useAuth } from './useAuth';

/** Whole dashboard summary in one database call. */
export function useDashboard(year = new Date().getFullYear()) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['dashboard', user?.id, year],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.rpc('dashboard_summary', { p_year: year })),
  });
}

export function useNotifications() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['notifications', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('notifications').select('id, type, title, body, link, read_at, created_at').eq('user_id', user.id).eq('channel', 'in_app').order('created_at', { ascending: false }).limit(50)),
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (ids) => unwrap(await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)),
    onMutate: (ids) => qc.setQueryData(['notifications', user.id], (old) => old?.map((n) => (ids.includes(n.id) ? { ...n, read_at: new Date().toISOString() } : n))),
  });
}

export function useAuditLog() {
  const { user } = useAuth();
  return useInfiniteQuery({
    queryKey: ['audit', user?.id],
    enabled: !!user,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      let q = supabase.from('audit_log').select('id, actor, action, target, details, created_at').eq('user_id', user.id).order('id', { ascending: false }).limit(200);
      if (pageParam) q = q.lt('id', pageParam);
      return unwrap(await q);
    },
    getNextPageParam: (last) => (last.length === 200 ? last[last.length - 1].id : undefined),
  });
}

export function useAutomationRules() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['rules', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('automation_rules').select('*').eq('user_id', user.id).order('created_at')),
  });
}

export function useSaveRule() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (rule) => {
      const row = unwrap(await supabase.from('automation_rules').upsert({ ...rule, user_id: user.id }).select().single());
      await supabase.rpc('log_action', { p_action: rule.id ? 'automation.rule_updated' : 'automation.rule_created', p_target: row.id, p_details: { scope: row.scope, daily_cap: row.daily_cap, active: row.active } });
      return row;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rules'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      unwrap(await supabase.from('automation_rules').delete().eq('id', id));
      await supabase.rpc('log_action', { p_action: 'automation.rule_deleted', p_target: id, p_details: {} });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rules'] }),
  });
}

export function useEmailAccounts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['email-accounts', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('email_accounts').select('id, provider, address, scopes, reply_tracking, status, last_error, created_at').eq('user_id', user.id)),
  });
}

export function useSavedSearches() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['saved-searches', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('saved_searches').select('*').eq('user_id', user.id).order('created_at')),
  });
}

export function useSaveSearch() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (s) => unwrap(await supabase.from('saved_searches').upsert({ ...s, user_id: user.id }).select().single()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['saved-searches'] });
      toast.success('Search saved. We will alert you about new results.');
    },
    onError: (e) => toast.error(e.message),
  });
}
