import type { IntakeAction, Channel, MergeReason, KnownType, RequestType } from './vocabulary.ts';
import type { Cursor, ManagerStatus, Missing, PermissionsEvent, FieldName, Track, NoContent, UserId } from '../../../contract/src/index.ts';

interface BaseIntake extends NoContent { readonly id: Cursor; readonly source: 'intake'; readonly at: string; readonly requestId: string }
export type IntakeEvent = BaseIntake & (
  | { readonly action: 'request_created'; readonly channel: Channel; readonly type: RequestType; readonly requester: string }
  | { readonly action: 'message_associated'; readonly channel: Channel; readonly requester: string; readonly reason: MergeReason; readonly confidence: number }   // requester: whoever sent the message
  | { readonly action: 'requester_added'; readonly requester: string; readonly reason: MergeReason; readonly confidence: number }
  | { readonly action: 'incomplete_request'; readonly missing: readonly FieldName[] }
  | { readonly action: 'data_completed'; readonly reason: MergeReason; readonly completed: readonly FieldName[] }
  | { readonly action: 'referred_to_triage'; readonly type: KnownType }
  | { readonly action: 'possible_duplicate'; readonly candidate: string; readonly confidence: number });

export type IntakeEventKey =
  | 'id' | 'source' | 'at' | 'requestId' | 'action'
  | 'channel' | 'type' | 'requester' | 'reason' | 'confidence' | 'missing' | 'completed' | 'candidate';

const BASE_INTAKE = ['id', 'source', 'at', 'requestId', 'action'] as const satisfies readonly IntakeEventKey[];
// Exact keys of each action, base included. Used by the privacy tests of the Intake and of the fictitious data.
export const INTAKE_EVENT_KEYS: Readonly<Record<IntakeAction, readonly IntakeEventKey[]>> = {
  request_created: [...BASE_INTAKE, 'channel', 'type', 'requester'],
  message_associated: [...BASE_INTAKE, 'channel', 'requester', 'reason', 'confidence'],
  requester_added: [...BASE_INTAKE, 'requester', 'reason', 'confidence'],
  incomplete_request: [...BASE_INTAKE, 'missing'],
  data_completed: [...BASE_INTAKE, 'reason', 'completed'],
  referred_to_triage: [...BASE_INTAKE, 'type'],
  possible_duplicate: [...BASE_INTAKE, 'candidate', 'confidence'],
};

export type Actor =
  | { readonly kind: 'user'; readonly id: UserId }
  | { readonly kind: 'module'; readonly module: 'manager' | 'triage' };
export type ManagerChange =
  | { readonly action: 'entered'; readonly type: KnownType }
  | { readonly action: 'track_assigned'; readonly track: Track }
  | { readonly action: 'taken' } | { readonly action: 'escalated' }
  | { readonly action: 'data_requested'; readonly missing: readonly Missing[] }
  | { readonly action: 'version_uploaded' } | { readonly action: 'ready' } | { readonly action: 'completed' };
export type ManagerEventData = NoContent & {
  readonly source: 'manager'; readonly at: string; readonly requestId: string; readonly commandId: string;
  readonly actor: Actor; readonly from: ManagerStatus | null; readonly to: ManagerStatus;
} & ManagerChange;
export type ManagerEvent = { readonly id: Cursor } & ManagerEventData;   // the id is set by whoever persists it

export type Event = IntakeEvent | ManagerEvent | PermissionsEvent;
