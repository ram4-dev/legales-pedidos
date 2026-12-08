import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_OF, SUMMARIES, EXAMPLE_EVENTS, fingerprintOf } from '../../src/contract/index.ts';
import type { ManagerCommand, Track, CommandType } from '../../src/contract/index.ts';
import { createManager } from '../../src/manager/manager.ts';
import { createMockRepository } from '../../src/manager/documents.ts';

const g = createManager({ now: () => '2026-12-02T10:00:00.000Z' });
const base = { commandId: 'r1', requestId: 'P-0042' } as const;

test('run reflects the command: status, assignee, missing fields, event and fingerprint', async () => {
  const cases: readonly (readonly [ManagerCommand, string, string | null])[] = [
    [{ ...base, type: 'enter', requestType: 'supplier' }, 'in_triage', 'entered'],
    [{ ...base, type: 'assign_track', track: 'drafting' }, 'in_drafting', 'track_assigned'],
    [{ ...base, type: 'take', by: 'carla' }, 'in_template', 'taken'],
    [{ ...base, type: 'request_data', by: 'carla', missing: ['term'] }, 'in_template', 'data_requested'],
    [{ ...base, type: 'upload_version', by: 'carla', sha256: 'a'.repeat(64), bytes: 3 }, 'in_template', 'version_uploaded'],
    [{ ...base, type: 'escalate', by: 'carla' }, 'in_specialized_review', 'escalated'],
    [{ ...base, type: 'mark_ready', by: 'carla' }, 'ready_for_delivery', 'ready'],
    [{ ...base, type: 'complete', by: 'carla' }, 'completed', 'completed'],
  ];
  const types: CommandType[] = [];
  for (const [c, status, action] of cases) {
    types.push(c.type);
    const d = await g.run(c);
    assert.equal(d.kind, 'applied');
    if (d.kind !== 'applied') return;
    assert.equal(d.request.id, 'P-0042');
    assert.equal(d.request.status, status);
    assert.deepEqual(d.request.applied, [{ commandId: 'r1', fingerprint: fingerprintOf(c) }]);
    assert.equal(d.request.type, c.type === 'enter' ? 'supplier' : 'nda');
    assert.equal(d.event.action, action);
    assert.equal(d.event.to, status);
    assert.equal(d.event.from, null);
    assert.equal(d.event.at, '2026-12-02T10:00:00.000Z');
    assert.deepEqual(d.event.actor, c.type === 'enter' ? { kind: 'module', module: 'manager' }
      : c.type === 'assign_track' ? { kind: 'module', module: 'triage' } : { kind: 'user', id: 'carla' });
    if (d.request.status === 'in_triage') assert.equal('assignee' in d.request, false);
    else assert.equal(d.request.assignee, c.type === 'assign_track' || c.type === 'escalate' ? null : 'carla');
    if (c.type === 'request_data') assert.deepEqual(d.request.missing, ['term']);
  }
  assert.equal(new Set(types).size, 8);
});

test('queue returns the fixed list for each track, with no assignee', async () => {
  const expected: Readonly<Record<Track, readonly string[]>> = {
    template: ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008'],
    drafting: ['P-0002', 'P-0004'],
    specialized_review: ['P-0003', 'P-0010'],
  };
  for (const [track, ids] of Object.entries(expected) as [Track, readonly string[]][]) {
    const c = await g.queue(track);
    assert.deepEqual(c.map((p) => p.id), ids);
    for (const p of c) assert.deepEqual([p.status, 'assignee' in p && p.assignee], [STATUS_OF[track], null]);
  }
});

test('summary returns the summary with that id or undefined', async () => {
  assert.deepEqual(await g.summary(SUMMARIES.in_drafting.id), SUMMARIES.in_drafting);
  assert.equal(await g.summary('P-9999'), undefined);
});

test('readSince(null) returns the example manager events and another cursor returns empty', async () => {
  const r = await g.readSince(null);
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.deepEqual(r.events.map((h) => h.id), ['manager:1', 'manager:2', 'manager:3', 'manager:4']);
  assert.equal(r.cursor, 'manager:4');
  assert.deepEqual(r.events, EXAMPLE_EVENTS.filter((h) => h.source === 'manager'));
  assert.deepEqual(await g.readSince('manager:2'), { kind: 'ok', events: [], cursor: 'manager:2' });
});

test('the mock repository uploads from the input, rejects empty content and reads fixed data', async () => {
  const repo = createMockRepository(() => '2026-12-02T10:00:00.000Z');
  const content = new TextEncoder().encode('hola');
  const s = await repo.uploadVersion({ commandId: 'r1', requestId: 'P-0042', by: 'julia', content });
  assert.equal(s.kind, 'upload');
  if (s.kind !== 'upload') return;
  assert.deepEqual(s.version, {
    requestId: 'P-0042', version: 1, sha256: 'b221d9dbb083a7f33428d7c2a3c3198ae925614d70210e28716ccaa7cd4ddb79', bytes: 4,
    uploadedBy: 'julia', at: '2026-12-02T10:00:00.000Z', link: 'internal:documents/P-0042/v1',
  });
  assert.deepEqual(await repo.uploadVersion({ commandId: 'r2', requestId: 'P-0042', by: 'julia', content: new Uint8Array() }), { kind: 'error', error: 'empty_content' });
  const v = await repo.current('P-0007');
  assert.equal(v?.version, 1);
  assert.equal(v?.link, 'internal:documents/P-0007/v1');
  assert.deepEqual(await repo.history('P-0007'), [v]);
  assert.equal((await repo.content('P-0007', 1))?.length, v?.bytes);
  assert.equal(await repo.content('P-0007', 2), undefined);
});
