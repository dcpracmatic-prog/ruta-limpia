import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

// Alta y datos de la empresa que contrata: perfil y WhatsApp propios.
// Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

export function CompanyOnboarding({ onCreated }: { onCreated: () => void }) {
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setSaving(true);
    const { error } = await supabase.rpc('create_company', {
      p_name: String(f.get('name') ?? ''),
      p_legal_name: String(f.get('legal_name') ?? '') || null,
      p_tax_id: String(f.get('tax_id') ?? '') || null,
      p_contact_name: String(f.get('contact_name') ?? '') || null,
      p_contact_email: String(f.get('contact_email') ?? '') || null,
      p_contact_phone: String(f.get('contact_phone') ?? '') || null,
    });
    setSaving(false);
    if (error) setMessage('No se pudo crear tu empresa. Revisa los datos e intenta de nuevo.');
    else onCreated();
  };
  return (
    <div className="settings-panel">
      <div className="settings-toolbar">
        <div>
          <h2>Registra tu empresa</h2>
          <p>Tú pones los datos de tu empresa, tu WhatsApp y tus ajustes. Nada viene preconfigurado.</p>
        </div>
      </div>
      <form className="settings-form" onSubmit={(e) => void submit(e)}>
        <div className="settings-form-grid">
          <label>Nombre de tu empresa<input name="name" required placeholder="Ej. Transportes del Norte" /></label>
          <label>Razón social<input name="legal_name" placeholder="Como aparece en tu acta" /></label>
          <label>RFC<input name="tax_id" placeholder="Tu RFC" /></label>
          <label>Tu nombre (contacto)<input name="contact_name" /></label>
          <label>Correo de contacto<input name="contact_email" type="email" /></label>
          <label>Teléfono de contacto<input name="contact_phone" type="tel" placeholder="+52…" /></label>
        </div>
        {message && <p role="alert">{message}</p>}
        <button className="primary-button" type="submit" disabled={saving}>
          {saving ? 'Creando…' : 'Crear mi empresa y entrar'}
        </button>
      </form>
    </div>
  );
}

type Profile = {
  legal_name: string; tax_id: string; address: string;
  contact_name: string; contact_email: string; contact_phone: string; website: string;
};
type Wa = {
  id: string; phone_number: string; display_name: string;
  phone_number_id: string; waba_id: string; meta_app_id: string; status: string;
};

export function CompanyPanel({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [wa, setWa] = useState<Wa | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void (async () => {
      const [p, w] = await Promise.all([
        supabase.from('company_profiles').select('*').eq('workspace_id', workspaceId).maybeSingle(),
        supabase.from('whatsapp_config').select('*').eq('workspace_id', workspaceId)
          .order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ]);
      setProfile((p.data as Profile) ?? {
        legal_name: '', tax_id: '', address: '', contact_name: '',
        contact_email: '', contact_phone: '', website: '',
      });
      setWa((w.data as Wa) ?? null);
    })();
  }, [workspaceId]);

  if (!profile) return <div className="settings-panel"><p>Cargando datos de tu empresa…</p></div>;

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const row = {
      workspace_id: workspaceId,
      legal_name: String(f.get('legal_name') ?? '') || null,
      tax_id: String(f.get('tax_id') ?? '') || null,
      address: String(f.get('address') ?? '') || null,
      contact_name: String(f.get('contact_name') ?? '') || null,
      contact_email: String(f.get('contact_email') ?? '') || null,
      contact_phone: String(f.get('contact_phone') ?? '') || null,
      website: String(f.get('website') ?? '') || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('company_profiles')
      .upsert(row, { onConflict: 'workspace_id' });
    setMessage(error ? 'No se guardó el perfil (solo owner/admin).' : 'Perfil de tu empresa guardado.');
  };

  const saveWa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const row = {
      workspace_id: workspaceId,
      phone_number: String(f.get('phone_number') ?? '') || null,
      display_name: String(f.get('display_name') ?? '') || null,
      phone_number_id: String(f.get('phone_number_id') ?? '') || null,
      waba_id: String(f.get('waba_id') ?? '') || null,
      meta_app_id: String(f.get('meta_app_id') ?? '') || null,
      status: 'pending',
    };
    const result = wa
      ? await supabase.from('whatsapp_config').update(row).eq('id', wa.id)
      : await supabase.from('whatsapp_config').insert(row);
    setMessage(result.error
      ? 'No se guardó tu WhatsApp (solo owner/admin).'
      : 'WhatsApp de tu empresa guardado. El token de Meta se configura en secreto, nunca en esta página.');
  };

  return (
    <div className="settings-panel">
      <div className="settings-toolbar">
        <div>
          <h2>Mi empresa: {workspaceName}</h2>
          <p>Estos datos son tuyos: perfil, contacto y el WhatsApp de tu empresa.</p>
        </div>
      </div>
      <form className="settings-form" onSubmit={(e) => void saveProfile(e)}>
        <div className="settings-form-grid">
          <label>Razón social<input name="legal_name" defaultValue={profile.legal_name ?? ''} /></label>
          <label>RFC<input name="tax_id" defaultValue={profile.tax_id ?? ''} /></label>
          <label>Dirección<input name="address" defaultValue={profile.address ?? ''} /></label>
          <label>Contacto<input name="contact_name" defaultValue={profile.contact_name ?? ''} /></label>
          <label>Correo<input name="contact_email" type="email" defaultValue={profile.contact_email ?? ''} /></label>
          <label>Teléfono<input name="contact_phone" type="tel" defaultValue={profile.contact_phone ?? ''} /></label>
          <label>Sitio web<input name="website" defaultValue={profile.website ?? ''} /></label>
        </div>
        <button className="primary-button" type="submit">Guardar perfil</button>
      </form>
      <form className="settings-form" onSubmit={(e) => void saveWa(e)}>
        <div className="settings-form-head">
          <h3>WhatsApp de mi empresa</h3>
          <p>Tu número y tus IDs de Meta. Estado actual: {wa?.status ?? 'sin registrar'}.</p>
        </div>
        <div className="settings-form-grid">
          <label>Número WhatsApp Business<input name="phone_number" type="tel" placeholder="+521…" defaultValue={wa?.phone_number ?? ''} /></label>
          <label>Nombre visible<input name="display_name" defaultValue={wa?.display_name ?? ''} /></label>
          <label>Phone Number ID (Meta)<input name="phone_number_id" defaultValue={wa?.phone_number_id ?? ''} /></label>
          <label>WhatsApp Business Account ID<input name="waba_id" defaultValue={wa?.waba_id ?? ''} /></label>
          <label>App ID de Meta<input name="meta_app_id" defaultValue={wa?.meta_app_id ?? ''} /></label>
        </div>
        <button className="primary-button" type="submit">Guardar mi WhatsApp</button>
      </form>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
