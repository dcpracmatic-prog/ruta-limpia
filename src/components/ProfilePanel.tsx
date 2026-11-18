import { useState, type FormEvent } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth-context';
import type { UserRole } from '../types/auth';

export const roleLabels: Record<UserRole, string> = { operaciones: 'Operaciones', cobranza: 'Cobranza', gerencia: 'Gerencia' };
const MIN_PASSWORD_LENGTH = 8;

export function ProfilePanel({ onClose }: { onClose: () => void }) {
  const { session, profile, refreshProfile, signOut } = useAuth();
  const [editingName, setEditingName] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  if (!profile || !session) return null;

  const saveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const displayName = String(new FormData(event.currentTarget).get('display_name') ?? '').trim();
    if (displayName.length < 2 || displayName.length > 80) { setMessage({ tone: 'error', text: 'El nombre debe tener entre 2 y 80 caracteres.' }); return; }
    setSaving(true); setMessage(null);
    const { data, error } = await supabase.from('profiles').update({ display_name: displayName }).eq('id', profile.id).select('id').maybeSingle();
    setSaving(false);
    if (error || !data) { setMessage({ tone: 'error', text: 'No pudimos guardar tu nombre. Intenta de nuevo.' }); return; }
    await refreshProfile();
    setEditingName(false);
    setMessage({ tone: 'success', text: 'Tu nombre se actualizó.' });
  };

  const savePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (password.length < MIN_PASSWORD_LENGTH) { setMessage({ tone: 'error', text: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.` }); return; }
    if (password !== String(form.get('confirm') ?? '')) { setMessage({ tone: 'error', text: 'Las contraseñas no coinciden.' }); return; }
    setSaving(true); setMessage(null);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) { setMessage({ tone: 'error', text: 'No pudimos cambiar la contraseña. Intenta de nuevo.' }); return; }
    setChangingPassword(false);
    setMessage({ tone: 'success', text: 'Tu contraseña se cambió.' });
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog profile-dialog" role="dialog" aria-modal="true" aria-label="Mi perfil" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-header">
          <div className="profile-identity">
            <div className="avatar large">{initials(profile.display_name)}</div>
            <div><h2>{profile.display_name}</h2><span>{roleLabels[profile.role]}</span></div>
          </div>
          <button className="close-button" aria-label="Cerrar perfil" onClick={onClose}><X size={20} aria-hidden="true" /></button>
        </div>

        {message && <div className={`alert ${message.tone === 'success' ? 'success' : 'error'}`} role="status"><AlertTriangle size={17} /> {message.text}</div>}

        <div className="dialog-section">
          <div className="section-title"><h3>Datos de la cuenta</h3></div>
          {editingName ? (
            <form className="profile-form" onSubmit={(e) => void saveName(e)}>
              <label>Nombre completo<input name="display_name" defaultValue={profile.display_name} maxLength={80} required autoFocus /></label>
              <div className="form-actions">
                <button className="secondary-button" type="button" onClick={() => setEditingName(false)} disabled={saving}>Cancelar</button>
                <button className="primary-button" type="submit" disabled={saving}><Check size={16} /> {saving ? 'Guardando...' : 'Guardar'}</button>
              </div>
            </form>
          ) : (
            <dl className="profile-facts">
              <div><dt>Nombre</dt><dd>{profile.display_name}</dd></div>
              <div><dt>Correo</dt><dd>{session.user.email}</dd></div>
              <div><dt>Rol</dt><dd>{roleLabels[profile.role]}</dd></div>
              <div><dt>Miembro desde</dt><dd>{new Date(profile.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' })}</dd></div>
              <button className="secondary-button profile-edit" onClick={() => { setEditingName(true); setMessage(null); }}>Editar nombre</button>
            </dl>
          )}
        </div>

        <div className="dialog-section">
          <div className="section-title"><h3>Seguridad</h3></div>
          {changingPassword ? (
            <form className="profile-form" onSubmit={(e) => void savePassword(e)}>
              <label>Contraseña nueva<input name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required /></label>
              <label>Confirma la contraseña<input name="confirm" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required /></label>
              <div className="form-actions">
                <button className="secondary-button" type="button" onClick={() => setChangingPassword(false)} disabled={saving}>Cancelar</button>
                <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Cambiar contraseña'}</button>
              </div>
            </form>
          ) : (
            <button className="secondary-button profile-edit" onClick={() => { setChangingPassword(true); setMessage(null); }}>Cambiar contraseña</button>
          )}
        </div>

        <div className="dialog-footer">
          <button className="secondary-button" onClick={() => void signOut()}>Cerrar sesión</button>
        </div>
      </div>
    </div>
  );
}

function initials(name: string) {
  return name.split(' ').filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
}
