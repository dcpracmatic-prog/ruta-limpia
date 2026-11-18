import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, MessageCircle, Phone, RefreshCw, X } from 'lucide-react';
import { supabase } from '../lib/supabase';

type WhatsappConfig = {
  id: string;
  phone_number: string | null;
  display_name: string | null;
  status: 'connected' | 'pending' | 'error' | 'disconnected';
  last_error: string | null;
  last_message_at: string | null;
  connected_at: string | null;
};

type WhatsappMessage = {
  id: string;
  direction: 'inbound' | 'outbound';
  from_phone: string;
  to_phone: string;
  body: string | null;
  media_mime_type: string | null;
  service_id: string | null;
  ai_handled: boolean;
  needs_human: boolean;
  created_at: string;
};

type StatusConfig = {
  label: string;
  tone: 'green' | 'amber' | 'red' | 'muted';
};

const statusConfig: Record<WhatsappConfig['status'], StatusConfig> = {
  connected: { label: 'Conectado', tone: 'green' },
  pending: { label: 'Pendiente', tone: 'amber' },
  error: { label: 'Error', tone: 'red' },
  disconnected: { label: 'Desconectado', tone: 'muted' },
};

const formatDate = (value: string | null) => {
  if (!value) return '—';
  return new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
};

export function WhatsappPanel() {
  const [config, setConfig] = useState<WhatsappConfig | null>(null);
  const [messages, setMessages] = useState<WhatsappMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState(false);

  const load = async () => {
    setLoading(true);
    const [cfgResult, msgResult] = await Promise.all([
      supabase.from('whatsapp_config').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('whatsapp_messages').select('*').order('created_at', { ascending: false }).limit(15),
    ]);
    if (cfgResult.data) setConfig(cfgResult.data as WhatsappConfig);
    if (msgResult.data) setMessages(msgResult.data as WhatsappMessage[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const saveConfig = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const phoneNumber = String(form.get('phone_number') ?? '').trim();
    const displayName = String(form.get('display_name') ?? '').trim();
    if (phoneNumber && !/^\+?\d{8,15}$/.test(phoneNumber)) {
      setMessage({ tone: 'error', text: 'El número debe incluir código de país, ej. +5215512345678.' });
      return;
    }
    setSaving(true); setMessage(null);
    const row = {
      phone_number: phoneNumber || null,
      display_name: displayName || null,
      status: 'pending' as const,
      last_error: null,
      connected_at: new Date().toISOString(),
    };
    const result = config
      ? await supabase.from('whatsapp_config').update(row).eq('id', config.id).select('*').maybeSingle()
      : await supabase.from('whatsapp_config').insert(row).select('*').maybeSingle();
    setSaving(false);
    if (result.error || !result.data) {
      setMessage({ tone: 'error', text: 'No pudimos guardar la configuración. Intenta de nuevo.' });
      return;
    }
    setConfig(result.data as WhatsappConfig);
    setEditing(false);
    setMessage({ tone: 'success', text: 'La configuración de WhatsApp se guardó. El estado se actualizará cuando Meta confirme la conexión.' });
  };

  const disconnect = async () => {
    if (!config) return;
    setSaving(true); setMessage(null);
    const { error } = await supabase.from('whatsapp_config').update({ status: 'disconnected', connected_at: null }).eq('id', config.id);
    setSaving(false);
    if (error) { setMessage({ tone: 'error', text: 'No pudimos desconectar el número.' }); return; }
    setConfig({ ...config, status: 'disconnected', connected_at: null });
    setMessage({ tone: 'success', text: 'El número de WhatsApp se desconectó.' });
  };

  if (loading) {
    return <div className="settings-panel"><div className="loading"><RefreshCw className="spin" /> Cargando configuración de WhatsApp...</div></div>;
  }

  const statusInfo = config ? statusConfig[config.status] : statusConfig.disconnected;

  return (
    <div className="settings-panel">
      <div className="settings-form-head">
        <h2>Conexión de WhatsApp</h2>
        <p>Conecta el número de WhatsApp Business para recibir evidencias y atender a los choferes.</p>
      </div>

      <div className={`whatsapp-status-card ${statusInfo.tone}`}>
        <div className="whatsapp-status-icon"><MessageCircle size={22} /></div>
        <div>
          <small>Estado de la conexión</small>
          <strong>{statusInfo.label}</strong>
          {config?.phone_number && <span className="whatsapp-phone"><Phone size={13} /> {config.phone_number}</span>}
          {config?.last_error && <span className="whatsapp-error-detail">{config.last_error}</span>}
        </div>
        <div className="whatsapp-status-meta">
          <div><small>Último mensaje</small><strong>{formatDate(config?.last_message_at ?? null)}</strong></div>
          <div><small>Conectado desde</small><strong>{formatDate(config?.connected_at ?? null)}</strong></div>
        </div>
      </div>

      {message && (
        <div className={`alert ${message.tone === 'success' ? 'success' : 'error'}`} role={message.tone === 'error' ? 'alert' : 'status'}>
          {message.tone === 'error' ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />} {message.text}
          <button onClick={() => setMessage(null)} aria-label="Cerrar mensaje"><X size={15} /></button>
        </div>
      )}

      {editing ? (
        <form className="settings-form" onSubmit={(event) => void saveConfig(event)}>
          <div className="settings-form-head">
            <h3>Datos de conexión</h3>
            <p>Registra el número de WhatsApp Business de tu empresa.</p>
          </div>
          <label>Número de teléfono<input name="phone_number" type="tel" placeholder="+5215512345678" defaultValue={config?.phone_number ?? ''} /></label>
          <label>Nombre visible (opcional)<input name="display_name" type="text" maxLength={80} placeholder="Ej. Operaciones Ruta Limpia" defaultValue={config?.display_name ?? ''} /></label>
          <div className="form-actions">
            <button className="secondary-button" type="button" onClick={() => setEditing(false)} disabled={saving}>Cancelar</button>
            <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar conexión'}</button>
          </div>
        </form>
      ) : (
        <div className="whatsapp-actions">
          <button className="secondary-button" onClick={() => { setEditing(true); setMessage(null); }}>
            {config?.phone_number ? 'Editar conexión' : 'Enlazar número'}
          </button>
          {config?.status === 'connected' && (
            <button className="secondary-button" onClick={() => void disconnect()} disabled={saving}>Desconectar</button>
          )}
        </div>
      )}

      <section className="settings-list" aria-label="Mensajes recientes">
        <h3>Mensajes recientes</h3>
        {!messages.length ? (
          <div className="empty-small">Aún no hay mensajes recibidos por WhatsApp.</div>
        ) : (
          <div className="whatsapp-messages">
            {messages.map((msg) => (
              <div className={`whatsapp-msg-row ${msg.direction}`} key={msg.id}>
                <div className="whatsapp-msg-dir">
                  <span className={`whatsapp-msg-badge ${msg.direction}`}>{msg.direction === 'inbound' ? 'Recibido' : 'Enviado'}</span>
                  {msg.ai_handled && <span className="status-pill cyan">IA</span>}
                  {msg.needs_human && <span className="status-pill red">Atención humana</span>}
                </div>
                <div className="whatsapp-msg-body">
                  <strong>{msg.from_phone}</strong>
                  <span>{msg.body ?? (msg.media_mime_type ? `Archivo ${msg.media_mime_type}` : 'Sin contenido')}</span>
                </div>
                <small>{formatDate(msg.created_at)}</small>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
