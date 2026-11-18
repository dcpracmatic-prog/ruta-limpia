import type { Status } from '../types/operations';

export const statusInfo: Record<Status, { label: string; color: string }> = {
  scheduled: { label: 'Programado', color: 'blue' },
  in_transit: { label: 'En ruta', color: 'cyan' },
  delivered: { label: 'Entregado', color: 'amber' },
  incident: { label: 'Con incidencia', color: 'red' },
  ready_for_billing: { label: 'Listo para cobro', color: 'green' },
};
