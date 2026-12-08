import { STATUS_OF, TRACK_OF, isStatusInTrack, normalizeMissing } from './vocabulary.ts';
import type { StatusInTrack, KnownType } from './vocabulary.ts';
import { isLegal } from '../../../contract/src/index.ts';
import type { ManagerStatus, Missing, EventSource, LegalPerson, Track, User, UserId } from '../../../contract/src/index.ts';
import type { Actor, ManagerChange, ManagerEventData, ManagerEvent } from './events.ts';

export interface Applied { readonly commandId: string; readonly fingerprint: string }
interface ManagerRequestBase { readonly id: string; readonly type: KnownType; readonly missing: readonly Missing[]; readonly applied: readonly Applied[] }
export type ManagerRequest = ManagerRequestBase & (
  | { readonly status: 'in_triage' }
  | { readonly status: StatusInTrack; readonly assignee: UserId | null }          // null = in its track's queue
  | { readonly status: 'ready_for_delivery' | 'completed'; readonly track: Track; readonly assignee: UserId });

export type ManagerCommand =
  | { readonly type: 'enter'; readonly commandId: string; readonly requestId: string; readonly requestType: KnownType }
  | { readonly type: 'assign_track'; readonly commandId: string; readonly requestId: string; readonly track: Track }
  | { readonly type: 'take' | 'escalate' | 'mark_ready' | 'complete'; readonly commandId: string; readonly requestId: string; readonly by: UserId }
  | { readonly type: 'request_data'; readonly commandId: string; readonly requestId: string; readonly by: UserId; readonly missing: readonly Missing[] }
  | { readonly type: 'upload_version'; readonly commandId: string; readonly requestId: string; readonly by: UserId; readonly sha256: string; readonly bytes: number };
export type CommandType = ManagerCommand['type'];
export const COMMAND_TYPES = [
  'enter', 'assign_track', 'take', 'escalate', 'request_data', 'upload_version', 'mark_ready', 'complete',
] as const satisfies readonly CommandType[];

// In which statuses each command is valid. enter is not here: it only creates.
export const STATUSES_WHERE_VALID: Readonly<Record<Exclude<CommandType, 'enter'>, readonly ManagerStatus[]>> = {
  assign_track: ['in_triage'],
  take: ['in_template', 'in_drafting', 'in_specialized_review'],
  escalate: ['in_template'],
  request_data: ['in_template', 'in_drafting', 'in_specialized_review'],
  upload_version: ['in_template', 'in_drafting', 'in_specialized_review'],
  mark_ready: ['in_template', 'in_drafting', 'in_specialized_review'],
  complete: ['ready_for_delivery'],
};

export type ManagerError =
  | { readonly error: 'nonexistent_request' } | { readonly error: 'unknown_user' } | { readonly error: 'not_legal' }
  | { readonly error: 'invalid_transition'; readonly status: ManagerStatus; readonly command: CommandType }
  | { readonly error: 'other_task'; readonly task: Track; readonly track: Track }
  | { readonly error: 'already_taken'; readonly assignee: UserId }
  | { readonly error: 'not_assignee' }
  | { readonly error: 'missing_data'; readonly missing: readonly Missing[] }
  | { readonly error: 'command_id_reused' };
export type Decision =
  | { readonly kind: 'applied'; readonly request: ManagerRequest; readonly event: ManagerEventData }
  | { readonly kind: 'no_change'; readonly reason: 'repeated' | 'already_there'; readonly request: ManagerRequest }
  | ({ readonly kind: 'error' } & ManagerError);
export interface Context { readonly now: string; user(id: UserId): User | undefined }

// JSON.stringify of a fixed tuple per type, without commandId.
export function fingerprintOf(c: ManagerCommand): string {
  switch (c.type) {
    case 'enter': return JSON.stringify([c.type, c.requestId, c.requestType]);
    case 'assign_track': return JSON.stringify([c.type, c.requestId, c.track]);
    case 'take':
    case 'escalate':
    case 'mark_ready':
    case 'complete': return JSON.stringify([c.type, c.requestId, c.by]);
    case 'request_data': return JSON.stringify([c.type, c.requestId, c.by, normalizeMissing(c.missing)]);
    case 'upload_version': return JSON.stringify([c.type, c.requestId, c.by, c.sha256, c.bytes]);
  }
}

type InTrack = Extract<ManagerRequest, { readonly status: StatusInTrack }>;

const isInTrack = (p: ManagerRequest): p is InTrack => isStatusInTrack(p.status);
const error = (e: ManagerError): Decision => ({ kind: 'error', ...e });

function event(c: ManagerCommand, ctx: Context, actor: Actor, from: ManagerStatus | null, to: ManagerStatus, change: ManagerChange): ManagerEventData {
  return { source: 'manager', at: ctx.now, requestId: c.requestId, commandId: c.commandId, actor, from, to, ...change };
}

// `current`, if present, has `current.id === c.requestId` (the caller guarantees it). Mutates nothing and does not read the clock.
export function decide(current: ManagerRequest | undefined, c: ManagerCommand, ctx: Context): Decision {
  const fingerprint = fingerprintOf(c);
  // 1) commandId already applied to this request
  const previous = current?.applied.find((x) => x.commandId === c.commandId);
  if (current !== undefined && previous !== undefined) {
    return previous.fingerprint === fingerprint ? { kind: 'no_change', reason: 'repeated', request: current } : error({ error: 'command_id_reused' });
  }
  const applied = (a: ManagerRequest): readonly Applied[] => [...a.applied, { commandId: c.commandId, fingerprint }];
  const module = (m: 'manager' | 'triage'): Actor => ({ kind: 'module', module: m });

  // 2) enter only creates; the rest need a request
  if (c.type === 'enter') {
    if (current !== undefined) return { kind: 'no_change', reason: 'already_there', request: current };
    const request: ManagerRequest = {
      id: c.requestId, type: c.requestType, missing: [], applied: [{ commandId: c.commandId, fingerprint }], status: 'in_triage',
    };
    return { kind: 'applied', request, event: event(c, ctx, module('manager'), null, 'in_triage', { action: 'entered', type: c.requestType }) };
  }
  if (current === undefined) return error({ error: 'nonexistent_request' });

  // 3) who
  let person: LegalPerson | undefined;
  if (c.type !== 'assign_track') {
    const user = ctx.user(c.by);
    if (user === undefined) return error({ error: 'unknown_user' });
    if (!isLegal(user)) return error({ error: 'not_legal' });
    person = user;
  }

  // 4) status
  if (!STATUSES_WHERE_VALID[c.type].includes(current.status)) {
    return error({ error: 'invalid_transition', status: current.status, command: c.type });
  }

  if (c.type === 'assign_track') {
    const status = STATUS_OF[c.track];
    const request: ManagerRequest = { id: current.id, type: current.type, missing: current.missing, applied: applied(current), status, assignee: null };
    return { kind: 'applied', request, event: event(c, ctx, module('triage'), current.status, status, { action: 'track_assigned', track: c.track }) };
  }

  const actor: Actor = { kind: 'user', id: c.by };

  if (c.type === 'complete') {
    // valid only in ready_for_delivery (check 4); here it only narrows the type
    if (current.status !== 'ready_for_delivery') return error({ error: 'invalid_transition', status: current.status, command: c.type });
    if (current.assignee !== c.by) return error({ error: 'not_assignee' });
    const request: ManagerRequest = { ...current, status: 'completed', applied: applied(current) };
    return { kind: 'applied', request, event: event(c, ctx, actor, 'ready_for_delivery', 'completed', { action: 'completed' }) };
  }

  // the rest are valid only in a track (check 4); here it only narrows the type
  if (!isInTrack(current)) return error({ error: 'invalid_transition', status: current.status, command: c.type });
  const e = current.status;

  // 5) task and assignee
  if (c.type === 'take') {
    if (person !== undefined && person.task !== TRACK_OF[e]) return error({ error: 'other_task', task: person.task, track: TRACK_OF[e] });
    if (current.assignee === c.by) return { kind: 'no_change', reason: 'already_there', request: current };
    if (current.assignee !== null) return error({ error: 'already_taken', assignee: current.assignee });
    return {
      kind: 'applied', request: { ...current, assignee: c.by, applied: applied(current) },
      event: event(c, ctx, actor, e, e, { action: 'taken' }),
    };
  }
  if (current.assignee !== c.by) return error({ error: 'not_assignee' });

  // 6) what is missing, and 7) apply
  switch (c.type) {
    case 'escalate': {
      const request: ManagerRequest = {
        id: current.id, type: current.type, missing: current.missing, applied: applied(current), status: 'in_specialized_review', assignee: null,
      };
      return { kind: 'applied', request, event: event(c, ctx, actor, e, 'in_specialized_review', { action: 'escalated' }) };
    }
    case 'request_data': {
      const missing = normalizeMissing(c.missing);
      if (missing.length === current.missing.length && missing.every((x, i) => x === current.missing[i])) {
        return { kind: 'no_change', reason: 'already_there', request: current };
      }
      return {
        kind: 'applied', request: { ...current, missing: missing, applied: applied(current) },
        event: event(c, ctx, actor, e, e, { action: 'data_requested', missing }),
      };
    }
    case 'upload_version':
      return {
        kind: 'applied', request: { ...current, applied: applied(current) },
        event: event(c, ctx, actor, e, e, { action: 'version_uploaded' }),
      };
    case 'mark_ready': {
      if (current.missing.length > 0) return error({ error: 'missing_data', missing: current.missing });
      const request: ManagerRequest = {
        id: current.id, type: current.type, missing: current.missing, applied: applied(current),
        status: 'ready_for_delivery', track: TRACK_OF[e], assignee: c.by,
      };
      return { kind: 'applied', request, event: event(c, ctx, actor, e, 'ready_for_delivery', { action: 'ready' }) };
    }
  }
}

export interface Manager extends EventSource<ManagerEvent> {   // implemented by #21
  run(c: ManagerCommand): Promise<Decision>;
  queue(track: Track): Promise<readonly ManagerRequest[]>;          // in that track with no assignee, in order of entry
}
