import type { ReactNode } from 'react';
import { useAuth } from '../lib/auth-context';
import { AuthLoading, AuthScreens, NewPasswordForm } from './AuthScreens';

export function AuthGate({ children }: { children: ReactNode }) {
  const { session, profile, loading, passwordRecovery, signOut } = useAuth();
  if (loading) return <AuthLoading />;
  if (!session) return <AuthScreens />;
  if (passwordRecovery) return <NewPasswordForm />;
  if (!profile) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-form auth-check">
            <h1>No pudimos cargar tu perfil</h1>
            <p>Revisa tu conexión e inténtalo de nuevo, o vuelve a iniciar sesión.</p>
            <button className="secondary-button auth-submit" type="button" onClick={() => void signOut()}>Cerrar sesión</button>
          </div>
        </div>
      </div>
    );
  }
  return children;
}
