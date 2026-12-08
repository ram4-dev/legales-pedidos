import { FIELD_NAMES } from '../../../contract/src/index.ts';
import type { ManagerStatus, Missing, Track } from '../../../contract/src/index.ts';

export const CHANNELS = ['email', 'chat'] as const;
export type Channel = (typeof CHANNELS)[number];
export const REQUEST_TYPES = ['nda', 'supplier', 'document_review', 'unknown'] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
export type KnownType = Exclude<RequestType, 'unknown'>;
export const MERGE_REASONS = ['thread', 'id_in_subject', 'duplicate'] as const;   // id_in_subject covers subject or text
export type MergeReason = (typeof MERGE_REASONS)[number];
export const INTAKE_ACTIONS = [
  'request_created', 'message_associated', 'requester_added', 'incomplete_request',
  'data_completed', 'referred_to_triage', 'possible_duplicate',
] as const;
export type IntakeAction = (typeof INTAKE_ACTIONS)[number];

export const STATUSES_IN_TRACK = ['in_template', 'in_drafting', 'in_specialized_review'] as const;
export type StatusInTrack = (typeof STATUSES_IN_TRACK)[number];
export const TRACK_OF: Readonly<Record<StatusInTrack, Track>> = {
  in_template: 'template', in_drafting: 'drafting', in_specialized_review: 'specialized_review',
};
export const STATUS_OF: Readonly<Record<Track, StatusInTrack>> = {
  template: 'in_template', drafting: 'in_drafting', specialized_review: 'in_specialized_review',
};

export function isStatusInTrack(e: ManagerStatus): e is StatusInTrack {
  return (STATUSES_IN_TRACK as readonly ManagerStatus[]).includes(e);
}

// No duplicates, in FIELD_NAMES order. Returns a new array.
export function normalizeMissing(xs: readonly Missing[]): readonly Missing[] {
  return FIELD_NAMES.filter((n) => xs.includes(n));
}
