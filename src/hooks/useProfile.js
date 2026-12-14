import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { callFunction, supabase, unwrap } from '@/lib/supabase';
import { useAuth } from './useAuth';

export function useProfile() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['profile', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('profiles').select('user_id, headline, summary, data, uncertain, confirmed_sections, years_experience, updated_at').eq('user_id', user.id).single()),
  });
}

export function useSaveProfile() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (patch) => unwrap(await supabase.from('profiles').update(patch).eq('user_id', user.id).select().single()),
    onSuccess: (row) => {
      qc.setQueryData(['profile', user.id], (old) => ({ ...old, ...row }));
      qc.invalidateQueries({ queryKey: ['strength'] });
    },
    onError: (e) => toast.error(e.message),
  });
}

export function usePreferences() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['preferences', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('preferences').select('*').eq('user_id', user.id).single()),
  });
}

export function useSavePreferences() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (patch) => unwrap(await supabase.from('preferences').update(patch).eq('user_id', user.id).select().single()),
    onSuccess: (row) => {
      qc.setQueryData(['preferences', user.id], row);
      toast.success('Preferences saved. Your matches will update shortly.');
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useDocuments() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['documents', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('documents').select('*').eq('user_id', user.id).order('created_at', { ascending: false })),
  });
}

/** Upload to the private bucket at <user_id>/<uuid>-<name>, create the row, then scan (and parse resumes). */
export function useUploadDocument() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ file, type, version_label = 'Default', is_default = false, expires_at = null, parse = true }) => {
      const safeName = file.name.replace(/[^\w.-]+/g, '_').slice(-80);
      const key = `${user.id}/${crypto.randomUUID()}-${safeName}`;
      const up = await supabase.storage.from('documents').upload(key, file, { contentType: file.type, upsert: false });
      if (up.error) throw up.error;
      const doc = unwrap(await supabase.from('documents').insert({ user_id: user.id, type, version_label, file_name: file.name, storage_key: key, mime: file.type, size_bytes: file.size, is_default, expires_at }).select().single());
      const result = type === 'resume' && parse ? await callFunction('parse-resume', { document_id: doc.id }) : await callFunction('scan-document', { document_id: doc.id });
      return { doc, result };
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['documents'] });
      qc.invalidateQueries({ queryKey: ['profile'] });
    },
  });
}

export function useUpdateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }) => unwrap(await supabase.from('documents').update(patch).eq('id', id).select().single()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['documents'] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (doc) => {
      await supabase.storage.from('documents').remove([doc.storage_key]);
      unwrap(await supabase.from('documents').delete().eq('id', doc.id));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['documents'] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useLinks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['links', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('portfolio_links').select('*').eq('user_id', user.id).order('created_at')),
  });
}

export function useAddLink() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (link) => {
      const row = unwrap(await supabase.from('portfolio_links').insert({ ...link, user_id: user.id }).select().single());
      const enriched = await callFunction('enrich-portfolio', { link_id: row.id }).catch(() => null);
      return { row, enriched };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['links'] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => unwrap(await supabase.from('portfolio_links').delete().eq('id', id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['links'] }),
  });
}

export function useAnswers() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['answers', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('answer_bank').select('*').eq('user_id', user.id).order('question_key')),
  });
}

export function useSaveAnswer() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (a) => unwrap(await supabase.from('answer_bank').upsert({ ...a, user_id: user.id }, { onConflict: 'user_id,question_key' }).select().single()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['answers'] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteAnswer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => unwrap(await supabase.from('answer_bank').delete().eq('id', id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['answers'] }),
  });
}

export function useConsents() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['consents', user?.id],
    enabled: !!user,
    queryFn: async () => Object.fromEntries((unwrap(await supabase.from('consents').select('purpose, granted').eq('user_id', user.id)) ?? []).map((c) => [c.purpose, c.granted])),
  });
}

export function useSetConsent() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ purpose, granted }) => {
      unwrap(await supabase.from('consents').upsert({ user_id: user.id, purpose, granted, updated_at: new Date().toISOString() }));
      await supabase.rpc('log_action', { p_action: `consent.${granted ? 'granted' : 'withdrawn'}`, p_target: purpose, p_details: {} });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consents'] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useUpdateUser() {
  const { user, reload } = useAuth();
  return useMutation({
    mutationFn: async (patch) => unwrap(await supabase.from('users').update(patch).eq('id', user.id).select().single()),
    onSuccess: () => reload(),
    onError: (e) => toast.error(e.message),
  });
}

export function useReferees() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['referees', user?.id],
    enabled: !!user,
    queryFn: async () => unwrap(await supabase.from('referees').select('*').eq('user_id', user.id).order('created_at')),
  });
}
