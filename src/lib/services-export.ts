import type { Service } from '../types/operations';
import { statusInfo } from './service-status';

const headers = [
  'Referencia',
  'Unidad',
  'Operador',
  'Responsable',
  'Origen',
  'Destino',
  'Estado',
  'Avance (%)',
  'Programado',
  'Entregado',
  'Listo para cobro',
  'Monto de cobro (MXN)',
];

const dateFormatter = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const formatDate = (value: string | null) => (value ? dateFormatter.format(new Date(value)) : '');

const escapeCell = (value: string) => {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
};

const slugify = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function buildServicesCsv(services: Service[]): string {
  const rows = services.map((service) => [
    service.reference,
    service.unit,
    service.operator_name,
    service.responsible,
    service.origin,
    service.destination,
    statusInfo[service.status].label,
    String(service.progress),
    formatDate(service.scheduled_at),
    formatDate(service.delivered_at),
    formatDate(service.billing_ready_at),
    service.billing_amount.toFixed(2),
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\r\n');
}

export function downloadServicesCsv(services: Service[], zoneName: string) {
  const content = `\uFEFF${buildServicesCsv(services)}`;
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const date = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `viajes-${slugify(zoneName) || 'zona'}-${date}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
