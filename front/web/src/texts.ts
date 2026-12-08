// Etiquetas de estados y mensajes de error. El texto siempre va escrito, nunca solo el color.
export const NO_CONNECTION = 'No se pudo conectar con el servidor';
export const NOT_FOUND = 'No encontrado';

const ERRORS: Readonly<Record<string, string>> = {
  other_task: 'Es de otra tarea',
  not_assignee: 'Solo puede hacerlo quien lo tomó',
  invalid_transition: 'No se puede en este estado',
  missing_data: 'Faltan datos',
  command_id_reused: 'Pedido repetido con otros datos',
  nonexistent_request: 'No encontrado',
  empty_content: 'El archivo está vacío',
  too_large: 'El archivo supera 1 MB',
  empty_body: 'El mensaje está vacío',
  no_version: 'Subí una versión primero',
  invalid_json: 'No se pudo mandar',
};

export const STATUSES: Readonly<Record<string, string>> = {
  received: 'Recibido',
  incomplete: 'Incompleto',
  in_triage: 'En Triage',
  in_template: 'En plantilla',
  in_drafting: 'En redacción',
  in_specialized_review: 'En revisión especializada',
  ready_for_delivery: 'Listo para entrega',
  completed: 'Completado',
};

export const MISSING: Readonly<Record<string, string>> = {
  counterparty: 'contraparte',
  purpose: 'propósito',
  service_scope: 'objeto del servicio',
  term: 'plazo',
  attached_document: 'documento adjunto',
  type: 'tipo de pedido',
};

export const CHANNELS: Readonly<Record<string, string>> = { email: 'Correo', chat: 'Chat' };

export const ROLES: Readonly<Record<string, string>> = {
  requester: 'solicitante',
  legal: 'Legales',
  employee: 'empleado',
  admin: 'admin',
};

// Las tareas se muestran con el nombre de siempre.
export const TASKS: Readonly<Record<string, string>> = {
  template: 'plantilla',
  drafting: 'redaccion',
  specialized_review: 'revision_especializada',
};

export const VIEWS: Readonly<Record<string, string>> = {
  simulator: 'Simulador',
  'my-requests': 'Mis pedidos',
  legal: 'Legales',
  notices: 'Avisos',
  audit: 'Auditoría',
  metrics: 'Métricas',
};

// `ya_tomado` lleva el nombre de quien tomó el pedido.
export function errorText(key: string, who?: string): string {
  if (key === 'already_taken') return `Ya lo tomó ${who ?? 'otra persona'}`;
  return ERRORS[key] ?? 'No se pudo completar la acción';
}

export function statusText(status: number): string {
  if (status === 0) return NO_CONNECTION;
  if (status === 404) return NOT_FOUND;
  return 'No se pudo completar la acción';
}

export const TYPES: Readonly<Record<string, string>> = {
  nda: 'NDA',
  supplier: 'Contrato con proveedor',
  document_review: 'Revisión de documento',
  unknown: 'Sin tipo',
};

export const OPEN_STATUSES = ['incomplete'];
