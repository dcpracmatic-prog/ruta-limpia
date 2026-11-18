import { useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowLeft, Mail, RefreshCw, Route } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth-context';
import type { AuthScreen } from '../types/auth';

const MIN_PASSWORD_LENGTH = 8;

const friendlyAuthError = (message: string) => {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login')) return 'Correo o contraseña incorrectos.';
  if (lower.includes('already registered') || lower.includes('already been registered')) return 'Ya existe una cuenta con ese correo.';
  if (lower.includes('password')) return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (lower.includes('rate limit') || lower.includes('too many')) return 'Hiciste demasiados intentos. Espera un momento e inténtalo de nuevo.';
  return 'No pudimos completar la operación. Revisa tu conexión e inténtalo de nuevo.';
};

export function AuthScreens() {
  const [screen, setScreen] = useState<AuthScreen>('login');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const switchScreen = (next: AuthScreen) => { setScreen(next); setError(''); };

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true); setError('');
    const { error: loginError } = await supabase.auth.signInWithPassword({
      email: String(form.get('email') ?? '').trim(),
      password: String(form.get('password') ?? ''),
    });
    setSubmitting(false);
    if (loginError) setError(friendlyAuthError(loginError.message));
  };

  const handleSignup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get('display_name') ?? '').trim();
    const signupEmail = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    if (displayName.length < 2) { setError('Escribe tu nombre completo.'); return; }
    if (password.length < MIN_PASSWORD_LENGTH) { setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`); return; }
    setSubmitting(true); setError('');
    const { data, error: signupError } = await supabase.auth.signUp({
      email: signupEmail,
      password,
      options: { data: { display_name: displayName } },
    });
    setSubmitting(false);
    if (signupError) { setError(friendlyAuthError(signupError.message)); return; }
    if (!data.session) { setEmail(signupEmail); switchScreen('check-email'); }
  };

  const handleRecovery = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const recoveryEmail = String(new FormData(event.currentTarget).get('email') ?? '').trim();
    setSubmitting(true); setError('');
    const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(recoveryEmail, { redirectTo: window.location.origin });
    setSubmitting(false);
    if (recoveryError) { setError(friendlyAuthError(recoveryError.message)); return; }
    setEmail(recoveryEmail);
    switchScreen('check-email');
  };

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand"><div className="brand-mark"><Route size={21} /></div><div><strong>Ruta Limpia</strong><span>Centro de control</span></div></div>

        {screen === 'login' && (
          <form className="auth-form" onSubmit={(e) => void handleLogin(e)}>
            <h1>Inicia sesión</h1>
            <p>Accede al centro de control de tu operación.</p>
            <label>Correo electrónico<input name="email" type="email" autoComplete="email" required /></label>
            <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
            {error && <div className="alert error" role="alert"><AlertTriangle size={17} /> {error}</div>}
            <button className="primary-button auth-submit" type="submit" disabled={submitting}>{submitting ? 'Entrando...' : 'Entrar'}</button>
            <div className="auth-links">
              <button type="button" onClick={() => switchScreen('recovery')}>¿Olvidaste tu contraseña?</button>
              <button type="button" onClick={() => switchScreen('signup')}>Crear cuenta</button>
            </div>
          </form>
        )}

        {screen === 'signup' && (
          <form className="auth-form" onSubmit={(e) => void handleSignup(e)}>
            <h1>Crea tu cuenta</h1>
            <p>Tu nombre aparecerá en el equipo y en los expedientes que atiendas.</p>
            <label>Nombre completo<input name="display_name" autoComplete="name" required maxLength={80} /></label>
            <label>Correo electrónico<input name="email" type="email" autoComplete="email" required /></label>
            <label>Contraseña<input name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required /><small>Mínimo {MIN_PASSWORD_LENGTH} caracteres.</small></label>
            {error && <div className="alert error" role="alert"><AlertTriangle size={17} /> {error}</div>}
            <button className="primary-button auth-submit" type="submit" disabled={submitting}>{submitting ? 'Creando cuenta...' : 'Crear cuenta'}</button>
            <div className="auth-links"><button type="button" onClick={() => switchScreen('login')}><ArrowLeft size={14} /> Ya tengo cuenta</button></div>
          </form>
        )}

        {screen === 'recovery' && (
          <form className="auth-form" onSubmit={(e) => void handleRecovery(e)}>
            <h1>Recupera tu acceso</h1>
            <p>Te enviaremos un enlace para elegir una contraseña nueva.</p>
            <label>Correo electrónico<input name="email" type="email" autoComplete="email" required /></label>
            {error && <div className="alert error" role="alert"><AlertTriangle size={17} /> {error}</div>}
            <button className="primary-button auth-submit" type="submit" disabled={submitting}>{submitting ? 'Enviando...' : 'Enviar enlace'}</button>
            <div className="auth-links"><button type="button" onClick={() => switchScreen('login')}><ArrowLeft size={14} /> Volver a iniciar sesión</button></div>
          </form>
        )}

        {screen === 'check-email' && (
          <div className="auth-form auth-check">
            <div className="auth-check-icon"><Mail size={24} /></div>
            <h1>Revisa tu correo</h1>
            <p>Enviamos un enlace a <strong>{email}</strong>. Ábrelo desde este mismo equipo para continuar.</p>
            <button className="secondary-button auth-submit" type="button" onClick={() => switchScreen('login')}>Volver a iniciar sesión</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function NewPasswordForm() {
  const { completePasswordRecovery, signOut } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    if (password.length < MIN_PASSWORD_LENGTH) { setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`); return; }
    setSubmitting(true); setError('');
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSubmitting(false);
    if (updateError) { setError(friendlyAuthError(updateError.message)); return; }
    completePasswordRecovery();
  };

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand"><div className="brand-mark"><Route size={21} /></div><div><strong>Ruta Limpia</strong><span>Centro de control</span></div></div>
        <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
          <h1>Elige una contraseña nueva</h1>
          <p>Usaremos esta contraseña la próxima vez que inicies sesión.</p>
          <label>Contraseña nueva<input name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required /><small>Mínimo {MIN_PASSWORD_LENGTH} caracteres.</small></label>
          {error && <div className="alert error" role="alert"><AlertTriangle size={17} /> {error}</div>}
          <button className="primary-button auth-submit" type="submit" disabled={submitting}>{submitting ? 'Guardando...' : 'Guardar contraseña'}</button>
          <div className="auth-links"><button type="button" onClick={() => void signOut()}>Cancelar</button></div>
        </form>
      </div>
    </div>
  );
}

export function AuthLoading() {
  return <div className="auth-loading"><RefreshCw className="spin" size={18} /> Cargando...</div>;
}
