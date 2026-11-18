import type { Session } from '@supabase/supabase-js';

export type UserRole = 'operaciones' | 'cobranza' | 'gerencia';

export type Profile = {
  id: string;
  display_name: string;
  role: UserRole;
  created_at: string;
};

export type AuthState = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
};

export type AuthScreen = 'login' | 'signup' | 'recovery' | 'check-email';
