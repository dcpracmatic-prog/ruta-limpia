import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowUpRight, Bell, Check, CheckCircle2, ChevronRight, CircleDollarSign,
  FileCheck2, FileText, LayoutDashboard, ListFilter, Menu, PackageCheck,
  RefreshCw, Route, Search, Settings, ShieldCheck, Truck, Upload, X,
} from 'lucide-react';
import { supabase } from './lib/supabase';
import { useAuth } from './lib/auth-context';
import { ProfilePanel, roleLabels } from './components/ProfilePanel';
import { EvidenceView } from './components/EvidenceView';
import { RouteMap } from './components/RouteMap';
import { createEvidenceUrl, uploadServiceEvidence, type EvidenceKind } from './lib/evidence';
import type { Evidence, Service, Status, Workspace } from './types/operations';
import { statusInfo } from './lib/service-status';
import { SettingsView } from './components/SettingsView';
import { CompanyOnboarding } from './components/CompanyPanel';

type Incident = { id: string; service_id: string; incident_type: string; occurred_at: string; impact: string; responsible: string; pending_action: string; resolved: boolean };
type Event = { id: string; service_id: string; event_type: string; title: string; detail: string | null; occurred_at: string };
type Validation = { id: string; service_id: string; validated_by: string; validated_at: string; accepted: boolean; notes: string | null };

const formatMoney = (value: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(value);
const formatTime = (value: string) => new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [services, setServices] = useState<Service[]>([]);
  const [evidences, setEvidences] = useState<Evidence[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [validation, setValidation] = useState<Validation | null>(null);
  const [selected, setSelected] = useState<Service | null>(null);
  const [drawerTab, setDrawerTab] = useState<'details' | 'map'>('details');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Status>('all');
  const [view, setView] = useState<'dashboard' | 'incidents' | 'billing' | 'evidences' | 'settings'>('dashboard');
  const [loading, setLoading] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { profile } = useAuth();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<{id:string;action_required:string;context:string;sent_at:string;read_at:string|null}[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    const [serviceResult, evidenceResult, incidentResult] = await Promise.all([
      supabase.from('services').select('*').eq('workspace_id', workspaceId).order('scheduled_at', { ascending: true }),
      supabase.from('evidences').select('*').order('uploaded_at', { ascending: false }),
      supabase.from('incidents').select('*').order('occurred_at', { ascending: false }),
    ]);
    if (serviceResult.error || evidenceResult.error || incidentResult.error) { setError('No pudimos cargar la operación. Revisa la conexión y vuelve a intentar.'); setLoading(false); return; }
    const scopedServices = (serviceResult.data ?? []) as Service[];
    const serviceIds = new Set(scopedServices.map((service) => service.id));
    setServices(scopedServices);
    setEvidences(((evidenceResult.data ?? []) as Evidence[]).filter((evidence) => serviceIds.has(evidence.service_id)));
    setIncidents(((incidentResult.data ?? []) as Incident[]).filter((incident) => serviceIds.has(incident.service_id)));
    const notifResult = await supabase.from('notifications').select('*').order('sent_at', { ascending: false }).limit(30);
    setNotifications(((notifResult.data ?? []) as typeof notifications).filter((n) => serviceIds.has((n as unknown as {service_id:string}).service_id)));
    setLoading(false);
  };

  const loadWorkspaces = async () => {
    await supabase.rpc('accept_my_invites');
    const { data, error: workspaceError } = await supabase.from('workspaces').select('id, name').order('name', { ascending: true });
    if (workspaceError) { setError('No pudimos cargar las zonas de trabajo. Revisa la conexión y vuelve a intentar.'); setLoading(false); return; }
    if (!data?.length) { setWorkspaces([]); setError('Registra tu empresa para empezar.'); setLoading(false); return; }
    setWorkspaces(data as Workspace[]);
    setWorkspaceId((current) => current || data[0].id);
  };

  useEffect(() => { void loadWorkspaces(); }, []);

  useEffect(() => { if (workspaceId) void load(); }, [workspaceId]);

  const changeWorkspace = (nextId: string) => {
    setWorkspaceId(nextId); setSelected(null); setValidation(null); setEvents([]);
  };

  const openService = async (service: Service) => {
    setSelected(service); setValidation(null);
    const [eventResult, validationResult] = await Promise.all([
      supabase.from('service_events').select('*').eq('service_id', service.id).order('occurred_at', { ascending: true }),
      supabase.from('delivery_validations').select('*').eq('service_id', service.id).maybeSingle(),
    ]);
    setEvents((eventResult.data ?? []) as Event[]); setValidation((validationResult.data as Validation | null) ?? null);
  };

  const filteredServices = useMemo(() => services.filter((service) => {
    const matchesQuery = `${service.reference} ${service.origin} ${service.destination} ${service.operator_name} ${service.responsible}`.toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (statusFilter === 'all' || service.status === statusFilter);
  }), [services, query, statusFilter]);
  const readyAmount = services.filter((s) => s.status === 'ready_for_billing').reduce((sum, s) => sum + Number(s.billing_amount), 0);
  const completeCount = services.filter((s) => s.status === 'ready_for_billing').length;
  const activeCount = services.filter((s) => s.status === 'in_transit').length;

  const validateDelivery = async () => {
    if (!selected) return;
    const serviceEvidence = evidences.filter((e) => e.service_id === selected.id);
    if (!serviceEvidence.length) { setError('Este expediente necesita al menos una evidencia antes de validar la entrega.'); return; }
    setSaving(true); setError('');
    const now = new Date().toISOString();
    const { error: validationError } = await supabase.from('delivery_validations').upsert({ service_id: selected.id, validated_by: profile?.display_name ?? 'Usuario de la empresa', accepted: true, notes: 'Entrega revisada y aceptada.' }, { onConflict: 'service_id' });
    if (validationError) { setError('No se pudo validar la entrega.'); setSaving(false); return; }
    const nextStatus: Status = 'ready_for_billing';
    const { error: updateError } = await supabase.from('services').update({ status: nextStatus, progress: 100, billing_ready_at: now }).eq('id', selected.id);
    if (updateError) { setError('La validación se guardó, pero el estado no pudo actualizarse.'); setSaving(false); return; }
    await supabase.from('service_events').insert({ service_id: selected.id, event_type: 'validation', title: 'Entrega validada', detail: 'Expediente listo para revisión de cobranza.', occurred_at: now });
    await load(); setSaving(false); setSelected({ ...selected, status: nextStatus, progress: 100, billing_ready_at: now }); setValidation({ id: 'new', service_id: selected.id, validated_by: profile?.display_name ?? 'Usuario de la empresa', validated_at: now, accepted: true, notes: 'Entrega revisada y aceptada.' });
  };

  const uploadEvidence = async (serviceId: string, file: File, kind: EvidenceKind, title: string) => {
    setUploading(true); setError('');
    const result = await uploadServiceEvidence({ serviceId, file, kind, title });
    setUploading(false);
    if ('error' in result) { setError(result.error); return false; }
    setEvidences((current) => [result.evidence, ...current]);
    return true;
  };

  const openEvidence = async (evidence: Evidence) => {
    if (!evidence.file_path) return;
    const url = await createEvidenceUrl(evidence.file_path);
    if (!url) { setError('No se pudo abrir este archivo.'); return; }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const setViewAndCloseNav = (next: typeof view) => { setView(next); setMobileNavOpen(false); };

  if (!profile) return null;
  if (!workspaces.length && !loading) return <div className="app-shell"><main className="main-content"><div className="page-wrap"><div className="page-heading"><div><h1>Bienvenido a Ruta Limpia</h1><p>La plataforma donde tu empresa mete sus pedidos y fletes, su WhatsApp y sus ajustes.</p></div></div>{notifOpen && <section className="settings-list" aria-label="Notificaciones"><h3>Notificaciones ({notifications.filter((n) => !n.read_at).length} sin leer)</h3>{!notifications.length && <div className="empty-small">Sin notificaciones. Aquí llegan alertas reales de tu operación.</div>}{notifications.map((n) => <div className="settings-list-row" key={n.id}><span><strong>{n.action_required}</strong> — {n.context}</span><small>{new Date(n.sent_at).toLocaleString('es-MX')}</small></div>)}</section>}
        {error && <div className="alert error" role="alert">{error}</div>}<CompanyOnboarding onCreated={() => void loadWorkspaces()} /></div></main></div>;
  const firstName = profile.display_name.split(' ')[0];
  const userInitials = profile.display_name.split(' ').filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase();

  const visibleIncidents = view === 'incidents' ? incidents : incidents.slice(0, 2);
  return <div className="app-shell"><a className="skip-link" href="#main-content">Saltar al contenido principal</a>
    <aside className={mobileNavOpen ? 'sidebar sidebar-open' : 'sidebar'}>
      <div className="brand"><div className="brand-mark"><Route size={21} /></div><div><strong>Ruta Limpia</strong><span>Centro de control</span></div></div>
      <label className="workspace"><span className="workspace-dot" /><select aria-label="Cambiar zona de trabajo" value={workspaceId} onChange={(event) => changeWorkspace(event.target.value)}>{workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}</select><ChevronRight size={15} /></label>
      <nav aria-label="Navegación principal"><p className="nav-label">OPERACIÓN</p><button className={view === 'dashboard' ? 'nav-item active' : 'nav-item'} onClick={() => setViewAndCloseNav('dashboard')}><LayoutDashboard size={18} /> Resumen operativo</button><button className={view === 'incidents' ? 'nav-item active' : 'nav-item'} onClick={() => setViewAndCloseNav('incidents')}><AlertTriangle size={18} /> Incidencias <b>{incidents.filter((i) => !i.resolved).length}</b></button><button className={view === 'evidences' ? 'nav-item active' : 'nav-item'} onClick={() => setViewAndCloseNav('evidences')}><FileCheck2 size={18} /> Evidencias</button><p className="nav-label">ADMINISTRACIÓN</p><button className={view === 'billing' ? 'nav-item active' : 'nav-item'} onClick={() => setViewAndCloseNav('billing')}><CircleDollarSign size={18} /> Cobranza <b className="green-count">{completeCount}</b></button><button className={view === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => setViewAndCloseNav('settings')}><Settings size={18} /> Configuración</button></nav>
      <div className="sidebar-bottom"><div className="online"><span /> {workspaces.length} empresa(s) · {services.length} pedido(s)</div><button className="profile profile-button" onClick={() => setProfileOpen(true)}><div className="avatar">{userInitials}</div><div><strong>{profile.display_name}</strong><span>{roleLabels[profile.role]}</span></div><ChevronRight size={15} /></button></div>
    </aside>
    {mobileNavOpen && <div className="sidebar-backdrop" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />}
    <main className="main-content">
      <header className="topbar"><button className="mobile-menu" aria-label={mobileNavOpen ? 'Cerrar navegación' : 'Abrir navegación'} aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen((open) => !open)}><Menu size={20} aria-hidden="true" /></button><div className="breadcrumb">Operación <ChevronRight size={15} /> <strong>{view === 'dashboard' ? 'Resumen operativo' : view === 'incidents' ? 'Incidencias' : view === 'evidences' ? 'Evidencias' : view === 'settings' ? 'Configuración' : 'Cobranza'}</strong></div><div className="top-actions"><button className="icon-button" aria-label="Ver notificaciones" onClick={() => setNotifOpen((o) => !o)}><Bell size={19} aria-hidden="true" />{notifications.some((n) => !n.read_at) && <span className="notification-dot" />}</button><button className="avatar-button" aria-label="Abrir mi perfil" onClick={() => setProfileOpen(true)}><div className="avatar">{userInitials}</div></button></div></header>
      <div className="page-wrap" id="main-content">
        <div className="page-heading"><div><div className="eyebrow">{new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: '2-digit', month: 'long' }).format(new Date()).toUpperCase()} · {formatTime(new Date().toISOString())}</div><h1>{view === 'dashboard' ? `${new Date().getHours() < 12 ? 'Buenos días' : new Date().getHours() < 19 ? 'Buenas tardes' : 'Buenas noches'}, ${firstName}.` : view === 'incidents' ? 'Incidencias activas' : view === 'evidences' ? 'Evidencias' : view === 'settings' ? 'Configuración' : 'Expedientes para cobrar'}</h1><p>{view === 'dashboard' ? 'Toda la operación en un solo lugar. Estos son los movimientos que requieren tu atención.' : view === 'incidents' ? 'Da seguimiento a lo que puede afectar la entrega y protege el compromiso con el cliente.' : view === 'evidences' ? 'Sube fotos y reportes de limpieza, y revisa el material de cada servicio.' : view === 'settings' ? 'Crea zonas, administra los viajes y la evidencia de cada servicio por separado.' : 'Servicios con entrega validada y evidencias completas, listos para el siguiente paso.'}</p></div><button className="refresh-button" onClick={() => void load()}><RefreshCw size={16} /> Actualizar</button></div>
        {notifOpen && <section className="settings-list" aria-label="Notificaciones"><h3>Notificaciones ({notifications.filter((n) => !n.read_at).length} sin leer)</h3>{!notifications.length && <div className="empty-small">Sin notificaciones. Aquí llegan alertas reales de tu operación.</div>}{notifications.map((n) => <div className="settings-list-row" key={n.id}><span><strong>{n.action_required}</strong> — {n.context}</span><small>{new Date(n.sent_at).toLocaleString('es-MX')}</small></div>)}</section>}
        {error && <div className="alert error" role="alert" aria-live="polite"><AlertTriangle size={17} /> {error}<button onClick={() => setError('')}><X size={15} /></button></div>}
        {view === 'dashboard' && <><section className="metrics"><Metric icon={<Truck />} label="Servicios en curso" value={String(activeCount)} detail={`${incidents.filter((i) => !i.resolved).length} con incidencia abierta`} tone="blue" /><Metric icon={<PackageCheck />} label="Entregas de hoy" value={String(services.filter((s) => (s.status === 'delivered' || s.status === 'ready_for_billing') && s.billing_ready_at && new Date(s.billing_ready_at).toDateString() === new Date().toDateString()).length)} detail="entregas registradas" tone="green" /><Metric icon={<AlertTriangle />} label="Incidencias abiertas" value={String(incidents.filter((i) => !i.resolved).length).padStart(2, '0')} detail="por resolver" tone="red" /><Metric icon={<CircleDollarSign />} label="Listos para cobrar" value={formatMoney(readyAmount)} detail={`${completeCount} expedientes completos`} tone="amber" /></section><section className="section-header"><div><h2>Servicios de hoy</h2><p>El expediente completo hace visible el siguiente paso.</p></div><span className="service-count">{filteredServices.length} servicios</span></section><div className="toolbar"><div className="search"><Search size={17} /><input aria-label="Buscar servicios" name="service-search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por ruta, unidad o responsable…" /></div><div className="filter-wrap"><ListFilter size={16} /><select aria-label="Filtrar por estado" name="status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | Status)}><option value="all">Todos los estados</option>{Object.entries(statusInfo).map(([key, info]) => <option key={key} value={key}>{info.label}</option>)}</select></div></div>{loading ? <div className="loading"><RefreshCw className="spin" /> Cargando operación...</div> : <ServiceTable services={filteredServices} onOpen={(service) => void openService(service)} />}</>}
        {view === 'billing' && <BillingView services={services.filter((s) => s.status === 'ready_for_billing')} onOpen={(service) => void openService(service)} />}
        {view === 'evidences' && <EvidenceView services={services} evidences={evidences} uploading={uploading} onUpload={uploadEvidence} onOpenEvidence={(evidence) => void openEvidence(evidence)} />}
        {view === 'settings' && <SettingsView workspaces={workspaces} workspaceId={workspaceId} services={services} evidences={evidences} uploading={uploading} onWorkspaceCreated={() => void loadWorkspaces()} onServicesChanged={() => void load()} onUpload={uploadEvidence} onOpenEvidence={(evidence) => void openEvidence(evidence)} />}
        {view === 'incidents' && <IncidentView incidents={visibleIncidents} services={services} onOpen={(service) => void openService(service)} />}
      </div>
    </main>
    {selected && <div className="modal-backdrop" onClick={() => setSelected(null)}><aside className="drawer" role="dialog" aria-modal="true" aria-label={`Expediente ${selected.reference}`} onClick={(e) => e.stopPropagation()}><div className="drawer-header"><div><span className={`status-pill ${statusInfo[selected.status].color}`}>{statusInfo[selected.status].label}</span><h2>{selected.reference}</h2><p>{selected.origin} <ArrowUpRight size={14} /> {selected.destination}</p></div><button className="close-button" aria-label="Cerrar expediente" onClick={() => setSelected(null)}><X size={20} aria-hidden="true" /></button></div><div className="drawer-tabs" role="tablist" aria-label="Vista del viaje"><button role="tab" aria-selected={drawerTab === 'details'} className={drawerTab === 'details' ? 'drawer-tab active' : 'drawer-tab'} onClick={() => setDrawerTab('details')}>Expediente</button><button role="tab" aria-selected={drawerTab === 'map'} className={drawerTab === 'map' ? 'drawer-tab active' : 'drawer-tab'} onClick={() => setDrawerTab('map')}>Mapa de ruta</button></div>{drawerTab === 'map' ? (<div className="drawer-body"><RouteMap origin={selected.origin} destination={selected.destination} progress={selected.progress} unit={selected.unit} /></div>) : (<div className="drawer-body"><div className="route-summary"><div><span>Cliente</span><strong>{selected.reference}</strong></div><div><span>Responsable</span><strong>{selected.responsible}</strong></div><div><span>Unidad / operador</span><strong>{selected.unit} · {selected.operator_name}</strong></div></div><div className="progress-card"><div className="progress-head"><span>Avance del servicio</span><strong>{selected.progress}%</strong></div><div className="progress-track"><span style={{ width: `${selected.progress}%` }} /></div><div className="step-labels"><span className="done">Salida</span><span className={selected.progress >= 60 ? 'done' : ''}>En ruta</span><span className={selected.progress >= 90 ? 'done' : ''}>Entrega</span><span className={selected.progress === 100 ? 'done' : ''}>Cobro</span></div></div><div className="drawer-section"><div className="section-title"><div><h3>Evidencias</h3><span>{evidences.filter((e) => e.service_id === selected.id).length} archivos</span></div><><input ref={fileInputRef} className="file-input" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { const file = event.target.files?.[0]; if (file && selected) void uploadEvidence(selected.id, file, file.type === 'application/pdf' ? 'report' : 'photo', ''); event.target.value = ''; }} /><button className="upload-button" onClick={() => fileInputRef.current?.click()} disabled={uploading}><Upload size={14} /> {uploading ? 'Cargando...' : 'Subir evidencia'}</button></></div>{evidences.filter((e) => e.service_id === selected.id).length ? evidences.filter((e) => e.service_id === selected.id).map((e) => <button className="evidence-row evidence-clickable" key={e.id} onClick={() => void openEvidence(e)} disabled={!e.file_path}><div className="evidence-icon"><FileText size={17} /></div><div><strong>{e.title}</strong><span>{e.notes ?? 'Sin observaciones'} · {formatTime(e.uploaded_at)}</span></div>{e.file_path ? <ArrowUpRight className="evidence-open" size={17} /> : <CheckCircle2 className="evidence-check" size={17} />}</button>) : <div className="empty-small">Aún no hay evidencias cargadas.</div>}</div><div className="drawer-section"><div className="section-title"><h3>Incidencias</h3><span>{incidents.filter((i) => i.service_id === selected.id).length}</span></div>{incidents.filter((i) => i.service_id === selected.id).map((i) => <div className="incident-card" key={i.id}><div className="incident-card-head"><AlertTriangle size={16} /><strong>{i.incident_type}</strong><span>{i.resolved ? 'Resuelta' : 'Abierta'}</span></div><p>{i.impact}</p><small>Próximo paso: {i.pending_action}</small></div>)}{!incidents.some((i) => i.service_id === selected.id) && <div className="empty-small">Sin incidencias registradas.</div>}</div><div className="drawer-section"><div className="section-title"><h3>Línea de tiempo</h3></div>{events.length ? <div className="timeline">{events.map((event) => <div className="timeline-item" key={event.id}><span className="timeline-dot" /><div><strong>{event.title}</strong><span>{event.detail}</span><small>{formatTime(event.occurred_at)}</small></div></div>)}</div> : <div className="empty-small">Este servicio todavía no tiene eventos registrados.</div>}</div></div>)}<div className="drawer-footer"><button className="secondary-button" onClick={() => void (async () => { const { data, error } = await supabase.rpc('export_service_file', { p_service_id: selected.id }); if (error || !data) { setError('No se pudo exportar el expediente.'); return; } const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `expediente-${selected.reference}.json`; a.click(); URL.revokeObjectURL(a.href); })()}>Exportar expediente</button>{validation ? <div className="validated"><ShieldCheck size={18} /><div><strong>Entrega validada</strong><span>Por {validation.validated_by} · {formatTime(validation.validated_at)}</span></div></div> : <button className="primary-button" onClick={() => void validateDelivery()} disabled={saving}><Check size={17} /> {saving ? 'Guardando...' : 'Validar entrega'}</button>}</div></aside></div>}
    {profileOpen && <ProfilePanel onClose={() => setProfileOpen(false)} />}
  </div>;
}

function Metric({ icon, label, value, detail, tone }: { icon: JSX.Element; label: string; value: string; detail: string; tone: string }) { return <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div></div>; }
function ServiceTable({ services, onOpen }: { services: Service[]; onOpen: (service: Service) => void }) { return <div className="table-card"><div className="table-head"><span>Servicio</span><span>Ruta</span><span>Responsable</span><span>Avance</span><span>Estado</span><span /></div>{services.map((service) => <button className="service-row" key={service.id} onClick={() => onOpen(service)}><div className="service-id"><div className="truck-icon"><Truck size={18} /></div><div><strong>{service.reference}</strong><span>{new Date(service.scheduled_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })} · {service.unit}</span></div></div><div className="route-cell"><span>{service.origin}</span><ArrowUpRight size={14} /><span>{service.destination}</span></div><div className="responsible"><div className="mini-avatar">{service.responsible.split(' ').map((n) => n[0]).join('').slice(0, 2)}</div>{service.responsible}</div><div className="row-progress"><div className="mini-progress"><span style={{ width: `${service.progress}%` }} /></div><span>{service.progress}%</span></div><span className={`status-pill ${statusInfo[service.status].color}`}>{statusInfo[service.status].label}</span><ChevronRight size={18} className="row-chevron" /></button>)}{!services.length && <div className="empty-state"><Search size={25} /><strong>No encontramos servicios</strong><span>Prueba con otro filtro o término de búsqueda.</span></div>}</div>; }
function BillingView({ services, onOpen }: { services: Service[]; onOpen: (service: Service) => void }) { const total = services.reduce((sum, s) => sum + Number(s.billing_amount), 0); return <><div className="billing-hero"><div className="billing-icon"><CircleDollarSign size={27} /></div><div><span>Disponible para cobranza</span><strong>{formatMoney(total)}</strong><p>{services.length} expedientes con entrega validada y evidencias completas.</p></div></div><div className="section-header"><div><h2>Cola de cobranza</h2><p>Abre cada expediente para revisar el contexto completo.</p></div></div><ServiceTable services={services} onOpen={onOpen} /></>; }
function IncidentView({ incidents, services, onOpen }: { incidents: Incident[]; services: Service[]; onOpen: (service: Service) => void }) { return <div className="incident-list">{incidents.map((incident) => { const service = services.find((s) => s.id === incident.service_id); return <div className="large-incident" key={incident.id}><div className="large-incident-icon"><AlertTriangle size={21} /></div><div className="large-incident-content"><div className="incident-top"><div><span className="eyebrow">{service?.reference ?? 'Servicio'}</span><h3>{incident.incident_type}</h3></div><span className={`status-pill ${incident.resolved ? 'green' : 'red'}`}>{incident.resolved ? 'Resuelta' : 'Requiere atención'}</span></div><p>{service?.origin} <ArrowUpRight size={14} /> {service?.destination}</p><div className="incident-meta"><div><span>Impacto</span><strong>{incident.impact}</strong></div><div><span>Responsable</span><strong>{incident.responsible}</strong></div><div><span>Próximo paso</span><strong>{incident.pending_action}</strong></div></div></div><button className="secondary-button" onClick={() => service && onOpen(service)}>Abrir expediente <ArrowUpRight size={16} /></button></div>})}{!incidents.length && <div className="empty-state"><CheckCircle2 size={29} /><strong>Todo bajo control</strong><span>No hay incidencias abiertas en este momento.</span></div>}</div>; }
