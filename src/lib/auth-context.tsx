import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { AuthState, Profile } from '../types/auth';

type AuthContextValue = AuthState & {
  passwordRecovery: boolean;
  refreshProfile: () => Promise<void>;
  completePasswordRecovery: () => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, role, created_at')
    .eq('id', userId)
    .maybeSingle();
  if (error) return null;
  return (data as Profile | null) ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, profile: null, loading: true });
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      (async () => {
        const profile = session ? await loadProfile(session.user.id) : null;
        setState({ session, profile, loading: false });
        if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
        if (event === 'SIGNED_OUT') setPasswordRecovery(false);
      })();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const refreshProfile = async () => {
    const userId = state.session?.user.id;
    if (!userId) return;
    const profile = await loadProfile(userId);
    setState((current) => ({ ...current, profile }));
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        ...state,
        passwordRecovery,
        refreshProfile,
        completePasswordRecovery: () => setPasswordRecovery(false),
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return value;
}
