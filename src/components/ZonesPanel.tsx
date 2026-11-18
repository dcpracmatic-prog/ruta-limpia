import { useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Workspace } from '../types/operations';

type ZonesPanelProps = {
  workspaces: Workspace[];
  currentWorkspaceId: string;
  onCreated: () => void;
};

export function ZonesPanel({ workspaces, currentWorkspaceId, onCreated }: ZonesPanelProps) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const createZone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('zone_name') ?? '').trim();
    if (name.length < 2 || name.length > 80) { setMessage({ tone: 'error', text: 'El nombre debe tener entre 2 y 80 caracteres.' }); return; }
    if (workspaces.some((workspace) => workspace.name.toLowerCase() === name.toLowerCase())) {
      setMessage({ tone: 'error', text: 'Ya existe una zona con ese nombre.' });
      return;
    }
    setSaving(true); setMessage(null);
    const { data, error } = await supabase.from('workspaces').insert({ name }).select('id, name').maybeSingle();
    setSaving(false);
    if (error || !data) { setMessage({ tone: 'error', text: 'No pudimos crear la zona. Intenta de nuevo.' }); return; }
    form.reset();
    setMessage({ tone: 'success', text: `La zona "${name}" se creó. Ya puedes seleccionarla en la barra lateral.` });
    onCreated();
  };

  return (
    <div className="settings-panel">
      <form className="settings-form" onSubmit={(event) => void createZone(event)}>
        <div className="settings-form-head">
          <h2>Nueva zona o sucursal</h2>
          <p>Agrupa servicios por zona. Cada zona aparece en el selector de la barra lateral.</p>
        </div>
        <label>
          Nombre
          <input name="zone_name" type="text" maxLength={80} placeholder="Ej. Sucursal Poniente" required />
        </label>
        {message && (
          <div className={`alert ${message.tone === 'success' ? 'success' : 'error'}`} role={message.tone === 'error' ? 'alert' : 'status'}>
            {message.tone === 'error' ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />} {message.text}
          </div>
        )}
        <button className="primary-button" type="submit" disabled={saving}><Plus size={16} /> {saving ? 'Creando...' : 'Crear zona'}</button>
      </form>

      <section className="settings-list" aria-label="Zonas existentes">
        <h3>Zonas existentes</h3>
        {workspaces.map((workspace) => (
          <div className="settings-list-row" key={workspace.id}>
            <strong>{workspace.name}</strong>
            {workspace.id === currentWorkspaceId && <span className="status-pill cyan">Zona actual</span>}
          </div>
        ))}
      </section>
    </div>
  );
}
