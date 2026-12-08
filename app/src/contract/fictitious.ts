import type { RequestStatus, RequestSummary } from '../../../contract/src/index.ts';
import type { Event } from './events.ts';

export const SUMMARIES: Readonly<Record<RequestStatus, RequestSummary>> = {
  received: { id: 'P-0001', status: 'received', requesters: ['laura.gomez@empresa.test'], assignee: null, missing: [] },
  incomplete: { id: 'P-0002', status: 'incomplete', requesters: ['martin.ruiz@empresa.test'], assignee: null, missing: ['counterparty'] },
  in_triage: { id: 'P-0003', status: 'in_triage', requesters: ['ana.torres@empresa.test'], assignee: null, missing: [] },
  in_template: {
    id: 'P-0004', status: 'in_template', requesters: ['laura.gomez@empresa.test', 'sofia.paz@empresa.test'], assignee: 'carla', missing: [],
  },
  in_drafting: { id: 'P-0005', status: 'in_drafting', requesters: ['diego.alvarez@empresa.test'], assignee: 'julia', missing: [] },
  in_specialized_review: {
    id: 'P-0006', status: 'in_specialized_review', requesters: ['sofia.paz@empresa.test'], assignee: null, missing: [],   // escalado por carla, en cola
  },
  ready_for_delivery: { id: 'P-0007', status: 'ready_for_delivery', requesters: ['martin.ruiz@empresa.test'], assignee: 'tomas', missing: [] },
  completed: { id: 'P-0008', status: 'completed', requesters: ['ana.torres@empresa.test'], assignee: 'pablo', missing: [] },
};

// La vida de P-0004 (nda de laura), por origen y en orden de cursor.
export const EXAMPLE_EVENTS: readonly Event[] = [
  { id: 'intake:1', source: 'intake', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0004', action: 'request_created', channel: 'email', type: 'nda', requester: 'laura.gomez@empresa.test' },
  { id: 'intake:2', source: 'intake', at: '2026-12-01T09:01:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['counterparty'] },
  { id: 'intake:3', source: 'intake', at: '2026-12-01T09:02:00.000Z', requestId: 'P-0004', action: 'requester_added', requester: 'sofia.paz@empresa.test', reason: 'thread', confidence: 1 },
  { id: 'intake:4', source: 'intake', at: '2026-12-01T09:03:00.000Z', requestId: 'P-0004', action: 'data_completed', reason: 'thread', completed: ['counterparty'] },
  { id: 'intake:5', source: 'intake', at: '2026-12-01T09:04:00.000Z', requestId: 'P-0004', action: 'referred_to_triage', type: 'nda' },
  {
    id: 'manager:1', source: 'manager', at: '2026-12-01T09:05:00.000Z', requestId: 'P-0004', commandId: 'intake:5',
    actor: { kind: 'module', module: 'manager' }, from: null, to: 'in_triage', action: 'entered', type: 'nda',
  },
  {
    id: 'manager:2', source: 'manager', at: '2026-12-01T09:06:00.000Z', requestId: 'P-0004', commandId: 'triage-0004',
    actor: { kind: 'module', module: 'triage' }, from: 'in_triage', to: 'in_template', action: 'track_assigned', track: 'template',
  },
  {
    id: 'manager:3', source: 'manager', at: '2026-12-01T09:07:00.000Z', requestId: 'P-0004', commandId: 'take-0004',
    actor: { kind: 'user', id: 'carla' }, from: 'in_template', to: 'in_template', action: 'taken',
  },
  {
    id: 'manager:4', source: 'manager', at: '2026-12-01T09:08:00.000Z', requestId: 'P-0004', commandId: 'version-0004',
    actor: { kind: 'user', id: 'carla' }, from: 'in_template', to: 'in_template', action: 'version_uploaded',
  },
  { id: 'permissions:1', source: 'permissions', at: '2026-12-01T09:09:00.000Z', requestId: 'P-0004', user: 'laura', action: 'access_allowed' },
  { id: 'permissions:2', source: 'permissions', at: '2026-12-01T09:10:00.000Z', requestId: 'P-0004', user: 'beto', action: 'access_denied' },
];
