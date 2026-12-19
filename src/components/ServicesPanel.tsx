import { useState } from 'react';
import { ArrowUpRight, ChevronRight, Download, Plus, Search, Truck } from 'lucide-react';
import { ServiceFormDialog } from './ServiceFormDialog';
import { statusInfo } from '../lib/service-status';
import { downloadServicesCsv } from '../lib/services-export';
import type { Service, Status } from '../types/operations';

type ServicesPanelProps = {
  workspaceId: string;
  workspaceName: string;
  services: Service[];
  onChanged: () => void;
};

type StatusFilter = Status | 'all';

const statusKeys = Object.keys(statusInfo) as Status[];

export function ServicesPanel({ workspaceId, workspaceName, services, onChanged }: ServicesPanelProps) {
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const search = query.trim().toLowerCase();
  const filtered = services.filter((service) => {
    if (statusFilter !== 'all' && service.status !== statusFilter) return false;
    if (!search) return true;
    return [service.reference, service.unit, service.operator_name, service.responsible, service.origin, service.destination]
      .some((value) => value.toLowerCase().includes(search));
  });

  return (
    <div className="settings-panel">
      <div className="settings-toolbar">
        <div>
          <h2>Pedidos y fletes de {workspaceName}</h2>
          <p>{filtered.length} de {services.length} {services.length === 1 ? 'viaje' : 'viajes'} mostrados.</p>
        </div>
        <div className="settings-toolbar-actions">
          <button className="secondary-button" onClick={() => downloadServicesCsv(filtered, workspaceName)} disabled={!filtered.length}>
            <Download size={16} /> Exportar CSV
          </button>
          <button className="primary-button" onClick={() => setEditing('new')}><Plus size={16} /> Nuevo pedido / flete</button>
        </div>
      </div>

      <div className="toolbar viajes-filters">
        <div className="search">
          <Search size={17} />
          <input aria-label="Buscar viajes" name="trip-search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por referencia, unidad, operador, origen…" />
        </div>
        <select aria-label="Filtrar por estado" className="filter-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
          <option value="all">Todos los estados</option>
          {statusKeys.map((key) => <option key={key} value={key}>{statusInfo[key].label}</option>)}
        </select>
      </div>

      {!services.length ? (
        <div className="empty-state">
          <Search size={25} />
          <strong>Sin pedidos en tu empresa</strong>
          <span>Mete tu primer pedido o flete para comenzar.</span>
        </div>
      ) : filtered.length ? (
        <div className="table-card">
          {filtered.map((service) => (
            <button className="service-row" key={service.id} onClick={() => setEditing(service)}>
              <div className="service-id">
                <div className="truck-icon"><Truck size={18} /></div>
                <div>
                  <strong>{service.reference}</strong>
                  <span>{service.unit} · {service.operator_name}</span>
                </div>
              </div>
              <div className="route-cell"><span>{service.origin}</span><ArrowUpRight size={14} /><span>{service.destination}</span></div>
              <div className="responsible">{service.responsible}</div>
              <span className={`status-pill ${statusInfo[service.status].color}`}>{statusInfo[service.status].label}</span>
              <ChevronRight size={18} className="row-chevron" />
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Search size={25} />
          <strong>Ningún viaje coincide</strong>
          <span>Cambia la búsqueda o el filtro de estado para ver más resultados.</span>
        </div>
      )}

      {editing && (
        <ServiceFormDialog
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          service={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
    </div>
  );
}
