import { useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, FileText, Image as ImageIcon, RefreshCw, Search, Upload } from 'lucide-react';
import { evidenceAccept, evidenceKindLabels, type EvidenceKind } from '../lib/evidence';
import type { Evidence } from '../types/operations';

type ServiceOption = { id: string; reference: string };

type EvidenceViewProps = {
  services: ServiceOption[];
  evidences: Evidence[];
  uploading: boolean;
  onUpload: (serviceId: string, file: File, kind: EvidenceKind, title: string) => Promise<boolean>;
  onOpenEvidence: (evidence: Evidence) => void;
};

const formatDate = (value: string) => new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export function EvidenceView({ services, evidences, uploading, onUpload, onOpenEvidence }: EvidenceViewProps) {
  const [serviceId, setServiceId] = useState('');
  const [kind, setKind] = useState<EvidenceKind>('photo');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [query, setQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const serviceReference = (id: string) => services.find((service) => service.id === id)?.reference ?? 'Servicio';
  const visibleEvidences = evidences.filter((evidence) => `${evidence.title} ${serviceReference(evidence.service_id)}`.toLowerCase().includes(query.toLowerCase()));

  const clearFile = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const changeKind = (nextKind: EvidenceKind) => {
    setKind(nextKind);
    clearFile();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || !serviceId) return;
    const saved = await onUpload(serviceId, file, kind, title);
    if (saved) { setTitle(''); clearFile(); }
  };

  return (
    <>
      <section className="evidence-upload-card" aria-labelledby="evidence-upload-title">
        <div className="section-title">
          <div>
            <h2 id="evidence-upload-title">Subir evidencia</h2>
            <span>Fotos en JPG, PNG o WebP y reportes en PDF, de hasta 10 MB.</span>
          </div>
        </div>
        <form className="evidence-form" onSubmit={(event) => void submit(event)}>
          <label>
            Servicio
            <select name="service" value={serviceId} onChange={(event) => setServiceId(event.target.value)} required>
              <option value="">Selecciona un servicio</option>
              {services.map((service) => <option key={service.id} value={service.id}>{service.reference}</option>)}
            </select>
          </label>
          <label>
            Tipo de archivo
            <select name="kind" value={kind} onChange={(event) => changeKind(event.target.value as EvidenceKind)}>
              {(Object.keys(evidenceKindLabels) as EvidenceKind[]).map((key) => <option key={key} value={key}>{evidenceKindLabels[key]}</option>)}
            </select>
          </label>
          <label>
            Título (opcional)
            <input name="title" type="text" value={title} maxLength={120} placeholder="Ej. Unidad limpia tras la entrega" onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Archivo
            <input ref={fileInputRef} className="evidence-file-input" name="file" type="file" accept={evidenceAccept[kind]} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <button className="primary-button" type="submit" disabled={uploading || !file || !serviceId}>
            {uploading ? <><RefreshCw className="spin" size={16} /> Subiendo...</> : <><Upload size={16} /> Subir evidencia</>}
          </button>
        </form>
      </section>

      <section className="section-header">
        <div>
          <h2>Archivos del expediente</h2>
          <p>Abre cada archivo con un enlace temporal y seguro.</p>
        </div>
        <span className="service-count">{visibleEvidences.length} archivos</span>
      </section>
      <div className="toolbar">
        <div className="search">
          <Search size={17} />
          <input aria-label="Buscar evidencias" name="evidence-search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por título o servicio…" />
        </div>
      </div>

      {visibleEvidences.length ? (
        <div className="table-card">
          {visibleEvidences.map((evidence) => (
            <button className="evidence-row evidence-clickable" key={evidence.id} onClick={() => onOpenEvidence(evidence)} disabled={!evidence.file_path}>
              <div className="evidence-icon">{evidence.mime_type?.startsWith('image/') ? <ImageIcon size={17} /> : <FileText size={17} />}</div>
              <div>
                <strong>{evidence.title}</strong>
                <span>{serviceReference(evidence.service_id)} · {evidence.mime_type === 'application/pdf' ? 'Reporte' : 'Foto'} · {formatDate(evidence.uploaded_at)}</span>
              </div>
              {evidence.file_path && <ArrowUpRight className="evidence-open" size={17} />}
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <FileText size={25} />
          <strong>Sin evidencias</strong>
          <span>Sube la primera foto o reporte de limpieza para comenzar.</span>
        </div>
      )}
    </>
  );
}
