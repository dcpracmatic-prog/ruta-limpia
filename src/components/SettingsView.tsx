import { useState } from 'react';
import { FileText, Layers, MessageCircle, Truck } from 'lucide-react';
import { ZonesPanel } from './ZonesPanel';
import { ServicesPanel } from './ServicesPanel';
import { EvidenceView } from './EvidenceView';
import { WhatsappPanel } from './WhatsappPanel';
import type { EvidenceKind } from '../lib/evidence';
import type { Evidence, Service, Workspace } from '../types/operations';

type SettingsTab = 'zones' | 'trips' | 'evidences' | 'whatsapp';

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
  { key: 'zones', label: 'Zonas y sucursales', icon: <Layers size={17} /> },
  { key: 'trips', label: 'Viajes', icon: <Truck size={17} /> },
  { key: 'evidences', label: 'Evidencias', icon: <FileText size={17} /> },
  { key: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle size={17} /> },
];

export function SettingsView({ workspaces, workspaceId, services, evidences, uploading, onWorkspaceCreated, onServicesChanged, onUpload, onOpenEvidence }: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('zones');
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
