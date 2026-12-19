import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import type { Service } from '../types/operations';

// Equipo con roles + finanzas reales de la empresa.
// Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

type Invite = { id: string; email: string; role: string; accepted_at: string | null };
type Expense = { id: string; category: string; amount: number; risk: string; spent_at: string };
type Invoice = { id: string; folio: string; amount: number; status: string; issued_at: string; credit_days: number };

export function TeamPanel({ workspaceId }: { workspaceId: string }) {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [message, setMessage] = useState('');
  const load = async () => {
    const { data } = await supabase.from('workspace_invites')
      .select('*').eq('workspace_id', workspaceId).order('created_at', { ascending: false });
    setInvites((data as Invite[]) ?? []);
  };
  useEffect(() => { void load(); }, [workspaceId]);
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const { error } = await supabase.from('workspace_invites').insert({
      workspace_id: workspaceId,
      email: String(f.get('email') ?? '').trim().toLowerCase(),
      role: String(f.get('role') ?? 'member'),
    });
    setMessage(error
      ? 'No se pudo invitar (solo owner/admin, correo único por empresa).'
      : 'Invitación creada. Esa persona se registra con ese correo y entra a tu empresa con su rol.');
    if (!error) { event.currentTarget.reset(); void load(); }
  };
  return (
    <div className="settings-panel">
      <div className="settings-toolbar"><div>
        <h2>Equipo de mi empresa</h2>
        <p>Invita por correo y asigna rol: operador solo WhatsApp, auxiliar monitorea, contador finanzas, admin control total.</p>
      </div></div>
      <form className="settings-form" onSubmit={(e) => void invite(e)}>
        <div className="settings-form-grid">
          <label>Correo de la persona<input name="email" type="email" required /></label>
          <label>Rol
            <select name="role">
              <option value="operador">Operador / chofer (solo WhatsApp)</option>
              <option value="auxiliar">Auxiliar administrativo</option>
              <option value="contador">Contador / finanzas</option>
              <option value="member">Miembro operativo</option>
              <option value="admin">Administrador / dirección</option>
            </select>
          </label>
        </div>
        {message && <p role="status">{message}</p>}
        <button className="primary-button" type="submit">Invitar a mi empresa</button>
      </form>
      <section className="settings-list"><h3>Invitaciones</h3>
        {!invites.length && <div className="empty-small">Aún no invitas a nadie.</div>}
        {invites.map((i) => (
          <div className="settings-list-row" key={i.id}>
            <span>{i.email} · {i.role}</span>
            <strong>{i.accepted_at ? 'Aceptada' : 'Pendiente de registro'}</strong>
          </div>
        ))}
      </section>
    </div>
  );
}

export function FinancePanel({ workspaceId, services }: { workspaceId: string; services: Service[] }) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [message, setMessage] = useState('');
  const [chain, setChain] = useState('');
  const load = async () => {
    const ids = services.map((s) => s.id);
    if (!ids.length) return;
    const [e, i] = await Promise.all([
      supabase.from('expense_risk').select('*').in('service_id', ids)
        .order('spent_at', { ascending: false }).limit(50),
      supabase.from('invoices').select('*').in('service_id', ids)
        .order('issued_at', { ascending: false }).limit(50),
    ]);
    setExpenses((e.data as Expense[]) ?? []);
    setInvoices((i.data as Invoice[]) ?? []);
  };
  useEffect(() => { void load(); }, [workspaceId, services.length]);

  const addInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const service = services.find((s) => s.id === String(f.get('service_id')));
    if (!service) return;
    const { error } = await supabase.from('invoices').insert({
      service_id: service.id, client_id: service.client_id,
      folio: String(f.get('folio') ?? ''),
      amount: Number(f.get('amount') ?? 0),
      issued_at: String(f.get('issued_at') ?? new Date().toISOString().slice(0, 10)),
      credit_days: Number(f.get('credit_days') ?? 0),
      penalty_clause: String(f.get('penalty_clause') ?? '') || null,
    });
    setMessage(error ? 'No se guardó la factura (revisa folio único y tu rol).'
      : 'Factura registrada. La cobranza automática la vigila según tus ajustes.');
    if (!error) { event.currentTarget.reset(); void load(); }
  };

  const verify = async (serviceId: string) => {
    const { data, error } = await supabase.rpc('verify_seal_chain', { p_service_id: serviceId });
    const row = Array.isArray(data) ? data[0] : data;
    setChain(error ? 'No se pudo verificar la cadena.'
      : `Cadena de custodia: ${row?.seals ?? 0} sellos, íntegra: ${row?.ok ? 'sí' : 'NO, revisar'}.`);
  };

  return (
    <div className="settings-panel">
      <div className="settings-toolbar"><div>
        <h2>Finanzas y sellos</h2>
        <p>Gastos con riesgo fiscal, facturas por cobrar y verificación de cadena por pedido.</p>
      </div></div>
      <section className="settings-list"><h3>Gastos recientes</h3>
        {!expenses.length && <div className="empty-small">Sin gastos registrados todavía.</div>}
        {expenses.map((x) => (
          <div className="settings-list-row" key={x.id}>
            <span>{x.category} · ${Number(x.amount).toLocaleString('es-MX')}</span>
            <strong>{x.risk === 'ok' ? 'OK' : `Riesgo fiscal: ${x.risk}`}</strong>
          </div>
        ))}
      </section>
      <form className="settings-form" onSubmit={(e) => void addInvoice(e)}>
        <div className="settings-form-head"><h3>Registrar factura por cobrar</h3></div>
        <div className="settings-form-grid">
          <label>Pedido / flete
            <select name="service_id" required>
              {services.map((s) => <option key={s.id} value={s.id}>{s.reference} · {s.origin} → {s.destination}</option>)}
            </select>
          </label>
          <label>Folio<input name="folio" required /></label>
          <label>Monto<input name="amount" type="number" min="0" step="0.01" required /></label>
          <label>Fecha de emisión<input name="issued_at" type="date" required /></label>
          <label>Días de crédito que tú das<input name="credit_days" type="number" min="0" required /></label>
          <label>Cláusula de penalización<input name="penalty_clause" placeholder="La de tu contrato" /></label>
        </div>
        {message && <p role="status">{message}</p>}
        <button className="primary-button" type="submit">Registrar factura</button>
      </form>
      <section className="settings-list"><h3>Facturas</h3>
        {!invoices.length && <div className="empty-small">Sin facturas todavía.</div>}
        {invoices.map((i) => (
          <div className="settings-list-row" key={i.id}>
            <span>{i.folio} · ${Number(i.amount).toLocaleString('es-MX')} · crédito {i.credit_days} días</span>
            <strong>{i.status}</strong>
          </div>
        ))}
      </section>
      <section className="settings-list"><h3>Verificar cadena de custodia</h3>
        {services.map((s) => (
          <div className="settings-list-row" key={s.id}>
            <span>{s.reference}</span>
            <button className="secondary-button" onClick={() => void verify(s.id)}>Verificar sellos</button>
          </div>
        ))}
        {chain && <p role="status">{chain}</p>}
      </section>
    </div>
  );
}
