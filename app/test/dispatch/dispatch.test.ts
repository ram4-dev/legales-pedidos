import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ManagerRequest } from '../../src/contract/index.ts';
import { dispatchCommands } from '../../src/dispatch/dispatch.ts';
import { USERS } from '../fake-permissions.ts';

const inTrack = (id: string, status: 'in_template' | 'in_drafting' | 'in_specialized_review', assignee: string | null): ManagerRequest =>
  ({ id, type: 'nda', missing: [], applied: [], status, assignee });

test('dispatch: each request without assignee goes to the person with its task and the lightest load, alternating on ties', () => {
  const c = dispatchCommands([inTrack('P-0001', 'in_template', null), inTrack('P-0002', 'in_template', null), inTrack('P-0003', 'in_template', null)], USERS);
  assert.deepEqual(c.map((x) => [x.requestId, 'by' in x ? x.by : '']), [['P-0001', 'carla'], ['P-0002', 'pablo'], ['P-0003', 'carla']]);
  assert.deepEqual(c.map((x) => x.commandId), ['dispatch:P-0001:in_template', 'dispatch:P-0002:in_template', 'dispatch:P-0003:in_template']);
});

test('dispatch: counts what each person already has and uses the task of each track', () => {
  const c = dispatchCommands([
    inTrack('P-0001', 'in_template', 'carla'),
    { id: 'P-0002', type: 'nda', missing: [], applied: [], status: 'ready_for_delivery', track: 'template', assignee: 'carla' },
    { id: 'P-0003', type: 'nda', missing: [], applied: [], status: 'completed', track: 'template', assignee: 'pablo' },
    inTrack('P-0004', 'in_template', null),
    inTrack('P-0005', 'in_drafting', null),
    inTrack('P-0006', 'in_specialized_review', null),
  ], USERS);
  assert.deepEqual(c.map((x) => [x.requestId, 'by' in x ? x.by : '']), [['P-0004', 'pablo'], ['P-0005', 'julia'], ['P-0006', 'tomas']]);
});

test('dispatch: with no pending requests or nobody with that task there are no commands', () => {
  assert.deepEqual(dispatchCommands([inTrack('P-0001', 'in_template', 'carla'), { id: 'P-0002', type: 'nda', missing: [], applied: [], status: 'in_triage' }], USERS), []);
  assert.deepEqual(dispatchCommands([inTrack('P-0001', 'in_drafting', null)], []), []);
});
