// What travels between app and the permissions API: request statuses, field names and Legal tasks.
export const INTAKE_STATUSES = ['received', 'incomplete'] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];
export const MANAGER_STATUSES = [
  'in_triage', 'in_template', 'in_drafting', 'in_specialized_review', 'ready_for_delivery', 'completed',
] as const;
export type ManagerStatus = (typeof MANAGER_STATUSES)[number];
export type RequestStatus = IntakeStatus | ManagerStatus;
export const REQUEST_STATUSES: readonly RequestStatus[] = [...INTAKE_STATUSES, ...MANAGER_STATUSES];
export const FIELD_NAMES = ['counterparty', 'purpose', 'service_scope', 'term', 'attached_document', 'type'] as const;
export type FieldName = (typeof FIELD_NAMES)[number];
export type Missing = FieldName;   // closed list
export const TRACKS = ['template', 'drafting', 'specialized_review'] as const;
export type Track = (typeof TRACKS)[number];
