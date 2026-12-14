import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { clearAllCaches } from '@/lib/queryClient';
import { setLocaleLater } from '@/i18n/lazy';

const AuthContext = createContext(null);

/**
 * status: 'loading' | 'signed_out' | 'two_step' (password login waiting for the emailed code) | 'ready'
 * aal: 'aal1' | 'aal2' (admins need aal2: authenticator app)
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading');

  const refresh = useCallback(async (s) => {
    if (!s) {
      setUser(null);
      setStatus('signed_out');
      return;
    }
    const [{ data: row }, { data: ok }] = await Promise.all([
      supabase.from('users').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.rpc('session_ok'),
    ]);
    setUser(row ?? null);
    setStatus(ok ? 'ready' : 'two_step');
    if (row?.locale && row.locale !== 'en') setLocaleLater(row.locale).catch(() => {});
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      refresh(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') clearAllCaches();
      if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'MFA_CHALLENGE_VERIFIED'].includes(event)) setTimeout(() => refresh(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [refresh]);

  const aal = useMemo(() => {
    try {
      return JSON.parse(atob(session?.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal ?? 'aal1';
    } catch {
      return 'aal1';
    }
  }, [session]);

  const value = useMemo(
    () => ({
      session,
      user,
      status,
      aal,
      isAdmin: user?.role === 'admin',
      reload: () => refresh(session),
      signOut: async () => {
        await supabase.auth.signOut({ scope: 'local' });
        await clearAllCaches();
      },
    }),
    [session, user, status, aal, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
