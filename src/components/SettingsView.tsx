import { useState } from 'react';
import { FileText, Layers, MessageCircle, Building2, CircleDollarSign, SlidersHorizontal, Users, Truck } from 'lucide-react';
import { ZonesPanel } from './ZonesPanel';
import { ServicesPanel } from './ServicesPanel';
import { EvidenceView } from './EvidenceView';
import { WhatsappPanel } from './WhatsappPanel';
import { WorkspaceSettingsPanel } from './WorkspaceSettingsPanel';
import { CompanyPanel } from './CompanyPanel';
import { FinancePanel, TeamPanel } from './TeamFinancePanel';
import type { EvidenceKind } from '../lib/evidence';
import type { Evidence, Service, Workspace } from '../types/operations';

type SettingsTab = 'equipo' | 'finanzas' | 'miempresa' | 'empresa' | 'zones' | 'trips' | 'evidences' | 'whatsapp';

type SettingsViewProps = {
  workspaces: Workspace[];
  workspaceId: string;
  services: Service[];
  evidences: Evidence[];
  uploading: boolean;
  onWorkspaceCreated: () => void;
  onServicesChanged: () => void;
  onUpload: (serviceId: string, file: File, kind: EvidenceKind, title: string) => Promise<boolean>;
  onOpenEvidence: (evidence: Evidence) => void;
};

const tabs: { key: SettingsTab; label: string; icon: JSX.Element }[] = [
  { key: 'equipo', label: 'Equipo y roles', icon: <Users size={17} /> },
  { key: 'finanzas', label: 'Finanzas y sellos', icon: <CircleDollarSign size={17} /> },
  { key: 'miempresa', label: 'Mi empresa y mi WhatsApp', icon: <Building2 size={17} /> },
  { key: 'empresa', label: 'Ajustes de mi empresa', icon: <SlidersHorizontal size={17} /> },
  { key: 'zones', label: 'Zonas y sucursales', icon: <Layers size={17} /> },
  { key: 'trips', label: 'Pedidos y fletes', icon: <Truck size={17} /> },
  { key: 'evidences', label: 'Evidencias', icon: <FileText size={17} /> },
  { key: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle size={17} /> },
];

export function SettingsView({ workspaces, workspaceId, services, evidences, uploading, onWorkspaceCreated, onServicesChanged, onUpload, onOpenEvidence }: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('empresa');
  const currentWorkspace = workspaces.find((workspace) => workspace.id === workspaceId);

  return (
    <div className="settings-view">
      <div className="settings-tabs" role="tablist" aria-label="Secciones de configuración">
        {tabs.map((item) => (
          <button
            key={item.key}
            role="tab"
            id={`settings-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`settings-panel-${item.key}`}
            className={tab === item.key ? 'settings-tab active' : 'settings-tab'}
            onClick={() => setTab(item.key)}
          >
            {item.icon} {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'equipo' && <TeamPanel workspaceId={workspaceId} />}
        {tab === 'finanzas' && <FinancePanel workspaceId={workspaceId} services={services} />}
        {tab === 'miempresa' && currentWorkspace && (
          <CompanyPanel workspaceId={workspaceId} workspaceName={currentWorkspace.name} />
        )}
        {tab === 'empresa' && currentWorkspace && (
          <WorkspaceSettingsPanel workspaceId={workspaceId} workspaceName={currentWorkspace.name} />
        )}
        {tab === 'zones' && <ZonesPanel workspaces={workspaces} currentWorkspaceId={workspaceId} onCreated={onWorkspaceCreated} />}
        {tab === 'trips' && currentWorkspace && (
          <ServicesPanel workspaceId={workspaceId} workspaceName={currentWorkspace.name} services={services} onChanged={onServicesChanged} />
        )}
        {tab === 'evidences' && (
          <EvidenceView services={services} evidences={evidences} uploading={uploading} onUpload={onUpload} onOpenEvidence={onOpenEvidence} />
        )}
        {tab === 'whatsapp' && <WhatsappPanel />}
      </div>
    </div>
  );
}
