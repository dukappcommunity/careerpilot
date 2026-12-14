import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { callFunction, supabase, unwrap } from '@/lib/supabase';
import { useAuth } from './useAuth';

const LIST = 'id, status, route, submitted_at, updated_at, created_at, confirmation, missing_items, opportunity_snapshot, opportunity:opportunities(id, type, slug, title, organization, category, deadline, status)';

/** After the expired-opportunity cleanup deletes a listing, applications keep a snapshot of it. */
export const withListing = (a) => (a && !a.opportunity && a.opportunity_snapshot ? { ...a, opportunity: { ...a.opportunity_snapshot, deleted: true } } : a);

export function useApplications() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['applications', user?.id],
    enabled: !!user,
    queryFn: async () => (unwrap(await supabase.from('applications').select(LIST).eq('user_id', user.id).order('updated_at', { ascending: false }).limit(2000)) ?? []).map(withListing),
  });
}

export function useApplication(id) {
  return useQuery({
    queryKey: ['application', id],
    enabled: !!id,
    queryFn: async () => withListing(unwrap(await supabase.from('applications').select('*, opportunity:opportunities(*, source:sources(name, connector, attribution))').eq('id', id).single())),
  });
}

export function useApplicationFor(opportunityId) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['application-for', opportunityId],
    enabled: !!user && !!opportunityId,
    queryFn: async () => unwrap(await supabase.from('applications').select('id, status, route').eq('user_id', user.id).eq('opportunity_id', opportunityId).maybeSingle()),
  });
}

/** Start or refresh: route + readiness check (server). */
export function useStartApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => callFunction('readiness-check', body),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['application', res.application_id] });
      qc.invalidateQueries({ queryKey: ['applications'] });
      qc.invalidateQueries({ queryKey: ['application-for'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => toast.error(e.message),
  });
}

/** Manual status changes with optimistic update (Kanban). Reserved statuses are refused by the database. */
export function useSetApplicationStatus() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ id, status, confirmation }) => {
      unwrap(await supabase.from('applications').update({ status, ...(confirmation ? { confirmation } : {}) }).eq('id', id));
      await supabase.rpc('log_action', { p_action: `application.status.${status}`, p_target: id, p_details: confirmation ? { confirmation } : {} });
    },
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: ['applications', user.id] });
      const prev = qc.getQueryData(['applications', user.id]);
      qc.setQueryData(['applications', user.id], (old) => old?.map((a) => (a.id === id ? { ...a, status, updated_at: new Date().toISOString() } : a)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      qc.setQueryData(['applications', user.id], ctx?.prev);
      toast.error(/approval gate/.test(e.message) ? 'That status is set automatically after you approve and send.' : e.message);
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: ['application', v.id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/** Save edits made on this application (overrides). Any edit clears a previous approval (database trigger). */
export function useSaveOverrides() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ application, overrides, progress }) => {
      const payload = { ...application.payload, ...(overrides ? { overrides: { ...(application.payload?.overrides ?? {}), ...overrides } } : {}) };
      unwrap(await supabase.from('applications').update({ payload, ...(progress ? { guided_progress: progress } : {}) }).eq('id', application.id));
      if (overrides) return callFunction('readiness-check', { application_id: application.id });
      return null;
    },
    onSuccess: (_r, v) => qc.invalidateQueries({ queryKey: ['application', v.application.id] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => callFunction('draft-content', body),
    onSuccess: (_r, v) => qc.invalidateQueries({ queryKey: ['application', v.application_id] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => callFunction('review-application', body),
    onSettled: (_r, _e, v) => {
      qc.invalidateQueries({ queryKey: ['application', v.application_id] });
      qc.invalidateQueries({ queryKey: ['applications'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useEmailAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => callFunction('send-email', body),
    onSettled: (_r, _e, v) => {
      if (v.application_id) qc.invalidateQueries({ queryKey: ['application', v.application_id] });
      qc.invalidateQueries({ queryKey: ['applications'] });
      qc.invalidateQueries({ queryKey: ['email-accounts'] });
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useNotes(applicationId) {
  return useQuery({
    queryKey: ['notes', applicationId],
    enabled: !!applicationId,
    queryFn: async () => unwrap(await supabase.from('application_notes').select('*').eq('application_id', applicationId).order('created_at', { ascending: false })),
  });
}

export function useAddNote() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (note) => unwrap(await supabase.from('application_notes').insert({ ...note, user_id: user.id })),
    onSuccess: (_r, v) => qc.invalidateQueries({ queryKey: ['notes', v.application_id] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useEmailMessages(applicationId) {
  return useQuery({
    queryKey: ['email-messages', applicationId],
    enabled: !!applicationId,
    queryFn: async () => unwrap(await supabase.from('email_messages').select('*').eq('application_id', applicationId).order('created_at')),
  });
}
