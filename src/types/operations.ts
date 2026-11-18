export type Workspace = { id: string; name: string };

export type Status = 'scheduled' | 'in_transit' | 'delivered' | 'incident' | 'ready_for_billing';

export type Service = {
  id: string;
  reference: string;
  origin: string;
  destination: string;
  unit: string;
  operator_name: string;
  responsible: string;
  scheduled_at: string;
  status: Status;
  progress: number;
  billing_amount: number;
  delivered_at: string | null;
  billing_ready_at: string | null;
  client_id: string;
  workspace_id: string;
};

export type Evidence = {
  id: string;
  service_id: string;
  evidence_type: 'pod' | 'photo' | 'document' | 'note';
  title: string;
  notes: string | null;
  uploaded_at: string;
  validated: boolean;
  file_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
};
