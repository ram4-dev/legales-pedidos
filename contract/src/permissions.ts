import type { RequestStatus, Missing } from './vocabulary.ts';
import type { UserId } from './people.ts';

// What app sends the permissions API for each request. The rules that decide with it live only in permissions-api.
export interface RequestSummary {
  readonly id: string; readonly status: RequestStatus; readonly assignee: UserId | null;
  readonly missing: readonly Missing[]; readonly requesters: readonly string[];   // emails, as the Intake gives them
}

export const VISIBLE_FIELDS = ['status', 'assignee', 'missing', 'content', 'attachments'] as const;
export type VisibleField = (typeof VISIBLE_FIELDS)[number];
export const ROLES_ON_REQUEST = ['requester', 'other_employee', 'legal_assignee', 'legal_other'] as const;
export type RoleOnRequest = (typeof ROLES_ON_REQUEST)[number];

export const ACCESSES = ['attachment', 'delivery'] as const;
export type Access = (typeof ACCESSES)[number];
export const ACCESS_RESULTS = ['allowed', 'denied'] as const;
export type AccessResult = (typeof ACCESS_RESULTS)[number];

// What the permissions API returns for each visible request. Never data from the summary.
export interface VisibleDecision {
  readonly id: string;
  readonly role: RoleOnRequest;                 // never other_employee
  readonly fields: readonly VisibleField[];     // not empty
}
