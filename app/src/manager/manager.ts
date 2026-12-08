import { STATUS_OF, SUMMARIES, EXAMPLE_EVENTS, fingerprintOf } from '../contract/index.ts';
import type {
  ManagerCommand, ManagerEventData, ManagerStatus, Manager, ManagerEvent, StatusRead, ManagerRequest, Track,
} from '../contract/index.ts';

const FIXED_NOW = '2026-12-01T09:00:00.000Z';
const MANAGER_EVENTS = EXAMPLE_EVENTS.filter((h): h is ManagerEvent => h.source === 'manager');

const QUEUES: Readonly<Record<Track, readonly string[]>> = {
  template: ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008'],
  drafting: ['P-0002', 'P-0004'],
  specialized_review: ['P-0003', 'P-0010'],
};

function requestOf(c: ManagerCommand): ManagerRequest {
  const base = { id: c.requestId, type: c.type === 'enter' ? c.requestType : 'nda', missing: [], applied: [{ commandId: c.commandId, fingerprint: fingerprintOf(c) }] } as const;
  switch (c.type) {
    case 'enter': return { ...base, status: 'in_triage' };
    case 'assign_track': return { ...base, status: STATUS_OF[c.track], assignee: null };
    case 'take':
    case 'upload_version': return { ...base, status: 'in_template', assignee: c.by };
    case 'request_data': return { ...base, missing: c.missing, status: 'in_template', assignee: c.by };
    case 'escalate': return { ...base, status: 'in_specialized_review', assignee: null };
    case 'mark_ready': return { ...base, status: 'ready_for_delivery', track: 'template', assignee: c.by };
    case 'complete': return { ...base, status: 'completed', track: 'template', assignee: c.by };
  }
}

function eventOf(c: ManagerCommand, to: ManagerStatus, at: string): ManagerEventData {
  const base = { source: 'manager', at, requestId: c.requestId, commandId: c.commandId, from: null, to } as const;
  switch (c.type) {
    case 'enter': return { ...base, actor: { kind: 'module', module: 'manager' }, action: 'entered', type: c.requestType };
    case 'assign_track': return { ...base, actor: { kind: 'module', module: 'triage' }, action: 'track_assigned', track: c.track };
    case 'take': return { ...base, actor: { kind: 'user', id: c.by }, action: 'taken' };
    case 'escalate': return { ...base, actor: { kind: 'user', id: c.by }, action: 'escalated' };
    case 'request_data': return { ...base, actor: { kind: 'user', id: c.by }, action: 'data_requested', missing: c.missing };
    case 'upload_version': return { ...base, actor: { kind: 'user', id: c.by }, action: 'version_uploaded' };
    case 'mark_ready': return { ...base, actor: { kind: 'user', id: c.by }, action: 'ready' };
    case 'complete': return { ...base, actor: { kind: 'user', id: c.by }, action: 'completed' };
  }
}

// Stateless mock: every response comes from the input or from fixed fictitious data.
export function createManager(o: { readonly now?: () => string } = {}): Manager & StatusRead {
  const now = o.now ?? (() => FIXED_NOW);
  return {
    async run(c) {
      const request = requestOf(c);
      return { kind: 'applied', request, event: eventOf(c, request.status, now()) };
    },
    async queue(track) {
      return QUEUES[track].map((id): ManagerRequest => ({
        id, type: 'nda', missing: [], applied: [], status: STATUS_OF[track], assignee: null,
      }));
    },
    async summary(id) {
      return Object.values(SUMMARIES).find((f) => f.id === id);
    },
    async readSince(since) {
      if (since !== null) return { kind: 'ok', events: [], cursor: since };
      return { kind: 'ok', events: MANAGER_EVENTS, cursor: MANAGER_EVENTS.at(-1)?.id ?? null };
    },
  };
}
