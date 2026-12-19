import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Service } from '../types/operations';

type ClientOption = { id: string; name: string };

type ServiceFormDialogProps = {
  workspaceId: string;
  workspaceName: string;
  service: Service | null;
  onClose: () => void;
  onSaved: () => void;
};

const toLocalInput = (iso: string) => {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const requiredFields = ['reference', 'client_id', 'origin', 'destination', 'unit', 'operator_name', 'responsible', 'scheduled_at'];

export function ServiceFormDialog({ workspaceId, workspaceName, service, onClose, onSaved }: ServiceFormDialogProps) {
  const [clients, setClients] = useState<ClientOption[] | null>(null);
  const [clientsError, setClientsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const { data, error: clientsLoadError } = await supabase.from('clients').select('id, name').eq('workspace_id', workspaceId).order('name', { ascending: true });
      if (clientsLoadError) { setClientsError(true); return; }
      setClients((data ?? []) as ClientOption[]);
    })();
  }, [workspaceId]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '').trim();
    if (requiredFields.some((key) => !text(key))) { setError('Completa todos los campos obligatorios.'); return; }
    const billingAmount = Number(text('billing_amount') || 0);
    if (!Number.isFinite(billingAmount) || billingAmount < 0) { setError('El monto de cobro debe ser un número mayor o igual a cero.'); return; }
    const scheduledAt = new Date(text('scheduled_at'));
    if (Number.isNaN(scheduledAt.getTime())) { setError('La fecha de programación no es válida.'); return; }

    let clientId = text('client_id');
    if (clientId === '__nuevo__') {
      const name = text('new_client_name');
      if (!name) { setError('Escribe el nombre de tu cliente nuevo.'); return; }
      const created = await supabase.from('clients').insert({
        workspace_id: workspaceId, name,
        contact_email: text('new_client_email') || null,
      }).select('id').single();
      if (created.error || !created.data) { setError('No pudimos crear el cliente.'); return; }
      clientId = created.data.id;
    }
    const row = {
      workspace_id: workspaceId,
      reference: text('reference'),
      client_id: clientId,
      origin: text('origin'),
      destination: text('destination'),
      unit: text('unit'),
      operator_name: text('operator_name'),
      responsible: text('responsible'),
      scheduled_at: scheduledAt.toISOString(),
      billing_amount: billingAmount,
    };

    setSaving(true); setError('');
    const result = service
      ? await supabase.from('services').update(row).eq('id', service.id).select('id').maybeSingle()
      : await supabase.from('services').insert(row).select('id').maybeSingle();
    setSaving(false);
    if (result.error?.code === '23505') { setError('Ya existe un viaje con esa referencia.'); return; }
    if (result.error || !result.data) { setError('No pudimos guardar el viaje. Revisa los datos e intenta de nuevo.'); return; }
    onSaved();
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog service-dialog" role="dialog" aria-modal="true" aria-label={service ? `Editar ${service.reference}` : 'Nuevo pedido / flete'} onClick={(event) => event.stopPropagation()}>
        <div className="dialog-header">
          <div>
            <h2>{service ? `Editar ${service.reference}` : 'Nuevo pedido / flete'}</h2>
            <span className="dialog-subtitle">Empresa: {workspaceName}</span>
          </div>
          <button className="close-button" aria-label="Cerrar formulario" onClick={onClose}><X size={20} aria-hidden="true" /></button>
        </div>

        <div className="dialog-section">
          {clientsError && <div className="alert error" role="alert"><AlertTriangle size={17} /> No pudimos cargar los clientes. Cierra e intenta de nuevo.</div>}
          {!clientsError && !clients && <div className="loading">Cargando clientes...</div>}
          {clients && (
            <form className="settings-form" onSubmit={(event) => void submit(event)}>
              <div className="settings-form-grid">
                <label>Referencia<input name="reference" type="text" maxLength={24} defaultValue={service?.reference ?? ''} required /></label>
                <label>Cliente
                  <select name="client_id" defaultValue={service?.client_id ?? clients[0]?.id ?? '__nuevo__'} required>
                    {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                    <option value="__nuevo__">+ Cliente nuevo (escribe abajo)</option>
                  </select>
                </label>
                <label>Nombre del cliente nuevo<input name="new_client_name" type="text" maxLength={120} placeholder="Solo si elegiste cliente nuevo" /></label>
                <label>Correo del cliente nuevo<input name="new_client_email" type="email" placeholder="Para cobranza" /></label>
                <label>Origen<input name="origin" type="text" maxLength={120} defaultValue={service?.origin ?? ''} required /></label>
                <label>Destino<input name="destination" type="text" maxLength={120} defaultValue={service?.destination ?? ''} required /></label>
                <label>Unidad<input name="unit" type="text" maxLength={60} defaultValue={service?.unit ?? ''} required /></label>
                <label>Operador<input name="operator_name" type="text" maxLength={120} defaultValue={service?.operator_name ?? ''} required /></label>
                <label>Responsable<input name="responsible" type="text" maxLength={120} defaultValue={service?.responsible ?? ''} required /></label>
                <label>Fecha y hora programada<input name="scheduled_at" type="datetime-local" defaultValue={toLocalInput(service?.scheduled_at ?? new Date().toISOString())} required /></label>
                <label>Monto de cobro (MXN)<input name="billing_amount" type="number" min="0" step="0.01" defaultValue={service?.billing_amount ?? 0} /></label>
              </div>
              {error && <div className="alert error" role="alert"><AlertTriangle size={17} /> {error}</div>}
              <div className="form-actions">
                <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>Cancelar</button>
                <button className="primary-button" type="submit" disabled={saving}><Check size={16} /> {saving ? 'Guardando...' : 'Guardar pedido'}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
