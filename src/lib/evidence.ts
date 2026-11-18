import { supabase } from './supabase';
import type { Evidence } from '../types/operations';

export type EvidenceKind = 'photo' | 'report';

export const evidenceKindLabels: Record<EvidenceKind, string> = { photo: 'Foto de limpieza', report: 'Reporte de limpieza (PDF)' };

const BUCKET = 'service-evidence';
const MAX_BYTES = 10 * 1024 * 1024;
const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const reportTypes = ['application/pdf'];

export const evidenceAccept: Record<EvidenceKind, string> = { photo: photoTypes.join(','), report: reportTypes.join(',') };

export function validateEvidenceFile(file: File, kind: EvidenceKind): string | null {
  const allowed = kind === 'photo' ? photoTypes : reportTypes;
  if (!allowed.includes(file.type)) return kind === 'photo' ? 'Las fotos deben ser JPG, PNG o WebP.' : 'El reporte debe ser un archivo PDF.';
  if (file.size > MAX_BYTES) return 'El archivo supera el límite de 10 MB.';
  return null;
}

export async function uploadServiceEvidence({ serviceId, file, kind, title }: { serviceId: string; file: File; kind: EvidenceKind; title: string }): Promise<{ evidence: Evidence } | { error: string }> {
  const invalid = validateEvidenceFile(file, kind);
  if (invalid) return { error: invalid };

  const safeName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  const filePath = `${serviceId}/${crypto.randomUUID()}-${safeName}`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(filePath, file, { contentType: file.type, upsert: false });
  if (uploadError) return { error: 'No se pudo cargar el archivo. Intenta de nuevo.' };

  const isPhoto = kind === 'photo';
  const { data, error: insertError } = await supabase
    .from('evidences')
    .insert({
      service_id: serviceId,
      evidence_type: isPhoto ? 'photo' : 'document',
      title: title.trim() || file.name,
      file_path: filePath,
      mime_type: file.type,
      size_bytes: file.size,
      notes: isPhoto ? 'Foto de limpieza cargada por operaciones.' : 'Reporte de limpieza cargado por operaciones.',
    })
    .select('*')
    .maybeSingle();
  if (insertError || !data) {
    await supabase.storage.from(BUCKET).remove([filePath]);
    return { error: 'No se pudo registrar el archivo en el expediente.' };
  }
  return { evidence: data as Evidence };
}

export async function createEvidenceUrl(filePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(filePath, 60 * 5);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
