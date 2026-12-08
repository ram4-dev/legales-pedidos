// Status labels and error messages. The text is always written out, never just the color.
export const NO_CONNECTION = 'Could not connect to the server';
export const NOT_FOUND = 'Not found';

const ERRORS: Readonly<Record<string, string>> = {
  other_task: 'Belongs to another task',
  not_assignee: 'Only the assignee can do this',
  invalid_transition: 'Not allowed in this status',
  missing_data: 'Missing data',
  command_id_reused: 'Repeated request with different data',
  nonexistent_request: 'Not found',
  empty_content: 'The file is empty',
  too_large: 'The file is over 1 MB',
  empty_body: 'The message is empty',
  no_version: 'Upload a version first',
  invalid_json: 'Could not send',
};

export const STATUSES: Readonly<Record<string, string>> = {
  received: 'Received',
  incomplete: 'Incomplete',
  in_triage: 'In triage',
  in_template: 'In template',
  in_drafting: 'In drafting',
  in_specialized_review: 'In specialized review',
  ready_for_delivery: 'Ready for delivery',
  completed: 'Completed',
};

export const MISSING: Readonly<Record<string, string>> = {
  counterparty: 'counterparty',
  purpose: 'purpose',
  service_scope: 'service scope',
  term: 'term',
  attached_document: 'attached document',
  type: 'request type',
};

export const CHANNELS: Readonly<Record<string, string>> = { email: 'Email', chat: 'Chat' };

export const ROLES: Readonly<Record<string, string>> = {
  requester: 'requester',
  legal: 'Legal',
  employee: 'employee',
  admin: 'admin',
};

// Tasks show under their code name.
export const TASKS: Readonly<Record<string, string>> = {
  template: 'template',
  drafting: 'drafting',
  specialized_review: 'specialized_review',
};

export const VIEWS: Readonly<Record<string, string>> = {
  simulator: 'Simulator',
  'my-requests': 'My requests',
  legal: 'Legal',
  notices: 'Notices',
  audit: 'Audit',
  metrics: 'Metrics',
};

// `already_taken` carries the name of whoever took the request.
export function errorText(key: string, who?: string): string {
  if (key === 'already_taken') return `Already taken by ${who ?? 'someone else'}`;
  return ERRORS[key] ?? 'Could not complete the action';
}

export function statusText(status: number): string {
  if (status === 0) return NO_CONNECTION;
  if (status === 404) return NOT_FOUND;
  return 'Could not complete the action';
}

export const TYPES: Readonly<Record<string, string>> = {
  nda: 'NDA',
  supplier: 'Supplier contract',
  document_review: 'Document review',
  unknown: 'No type',
};

export const OPEN_STATUSES = ['incomplete'];
