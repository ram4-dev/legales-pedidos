import type { RequestStatus, Missing } from './vocabulary.ts';
import type { UserId } from './people.ts';

// Lo que app le manda a la API de permisos por cada pedido. Las reglas que deciden con esto viven solo en api-permisos.
export interface RequestSummary {
  readonly id: string; readonly status: RequestStatus; readonly assignee: UserId | null;
  readonly missing: readonly Missing[]; readonly requesters: readonly string[];   // emails, como los da el Intake
}

export const VISIBLE_FIELDS = ['status', 'assignee', 'missing', 'content', 'attachments'] as const;
export type VisibleField = (typeof VISIBLE_FIELDS)[number];
export const ROLES_ON_REQUEST = ['requester', 'other_employee', 'legal_assignee', 'legal_other'] as const;
export type RoleOnRequest = (typeof ROLES_ON_REQUEST)[number];

export const ACCESSES = ['attachment', 'delivery'] as const;
export type Access = (typeof ACCESSES)[number];
export const ACCESS_RESULTS = ['allowed', 'denied'] as const;
export type AccessResult = (typeof ACCESS_RESULTS)[number];

// Lo que la API de permisos responde por cada pedido visible. Nunca datos de la ficha.
export interface VisibleDecision {
  readonly id: string;
  readonly role: RoleOnRequest;                 // nunca otro_empleado
  readonly fields: readonly VisibleField[];     // no vacío
}
