import test from 'node:test';
import assert from 'node:assert/strict';
import { AccessLog } from '../src/log.ts';
import type { EventSource, PermissionsEvent } from '../../contract/src/index.ts';

const CLOCK = '2026-12-06T12:00:00.000Z';
const createLog = (): AccessLog => new AccessLog(() => CLOCK);
const access = { requestId: 'P-0003', user: 'ana', action: 'access_allowed' } as const;

test('CA-P18: with an empty log, readSince(null) returns ok with no events and cursor null', async () => {
  assert.deepEqual(await createLog().readSince(null), { kind: 'ok', events: [], cursor: null });
});

test('CA-P18: record sets a contiguous id permissions:<n>, source permissions and at from the clock, and freezes the event', async () => {
  const r = createLog();
  const a = await r.record(access);
  const b = await r.record({ requestId: 'P-9999', user: null, action: 'access_denied' });
  assert.deepEqual(a, { id: 'permissions:1', source: 'permissions', at: CLOCK, requestId: 'P-0003', user: 'ana', action: 'access_allowed' });
  assert.equal(b.id, 'permissions:2');
  assert.equal(b.user, null);
  assert.ok(Object.isFrozen(a) && Object.isFrozen(b));
});

test('CA-P18: reading from the last cursor returns only what is new, and with nothing new returns the same cursor', async () => {
  const r = createLog();
  await r.record(access);
  const first = await r.readSince(null);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  assert.equal(first.cursor, 'permissions:1');
  assert.deepEqual(await r.readSince('permissions:1'), { kind: 'ok', events: [], cursor: 'permissions:1' });
  await r.record(access);
  const fresh = await r.readSince('permissions:1');
  assert.equal(fresh.kind, 'ok');
  if (fresh.kind !== 'ok') return;
  assert.deepEqual(fresh.events.map((h) => h.id), ['permissions:2']);
  assert.equal(fresh.cursor, 'permissions:2');
});

test('CA-P18: a malformed cursor, one from another source or one past the last gives invalid_cursor without rejecting', async () => {
  const r = createLog();
  await r.record(access);
  for (const c of ['permissions:0', 'permissions:x', '', 'intake:1', 'permissions:2']) {
    assert.deepEqual(await r.readSince(c), { kind: 'invalid_cursor' }, c);
  }
});

test('CA-P18: 20 concurrent records get unique contiguous ids, and changing what was read does not change the log', async () => {
  const r = createLog();
  const events = await Promise.all(Array.from({ length: 20 }, () => r.record(access)));
  assert.deepEqual(events.map((h) => h.id), Array.from({ length: 20 }, (_, i) => `permissions:${i + 1}`));
  const read = await r.readSince(null);
  assert.equal(read.kind, 'ok');
  if (read.kind !== 'ok') return;
  (read.events as PermissionsEvent[]).length = 0;
  const other = await r.readSince(null);
  assert.equal(other.kind === 'ok' ? other.events.length : -1, 20);
});

test('CA-P18: AccessLog satisfies EventSource<PermissionsEvent> and record rejects id, source, at and content keys (typecheck)', async () => {
  const f: EventSource<PermissionsEvent> = new AccessLog();
  assert.equal(typeof f.readSince, 'function');
  const r = createLog();
  const base = { requestId: 'P-0003', user: 'ana', action: 'access_allowed' } as const;
  // @ts-expect-error the log sets id
  await r.record({ ...base, id: 'permissions:9' });
  // @ts-expect-error the log sets source
  await r.record({ ...base, source: 'permissions' });
  // @ts-expect-error the log sets at
  await r.record({ ...base, at: CLOCK });
  // @ts-expect-error the event carries no content
  await r.record({ ...base, body: 'x' });
});

test('CA-U16: recording a listing stores exactly id, source, at, user, action and count, frozen and with a contiguous cursor', async () => {
  const r = createLog();
  const a = await r.record(access);
  const l = await r.record({ user: 'carla', action: 'listing', count: 4 });
  const empty = await r.record({ user: null, action: 'listing', count: 0 });
  assert.deepEqual(l, { id: 'permissions:2', source: 'permissions', at: CLOCK, user: 'carla', action: 'listing', count: 4 });
  assert.deepEqual(Object.keys(l), ['id', 'source', 'at', 'user', 'action', 'count']);
  assert.deepEqual(empty, { id: 'permissions:3', source: 'permissions', at: CLOCK, user: null, action: 'listing', count: 0 });
  assert.ok(Object.isFrozen(l) && Object.isFrozen(empty));
  assert.deepEqual(Object.keys(a), ['id', 'source', 'at', 'requestId', 'user', 'action']);
  const read = await r.readSince(null);
  assert.equal(read.kind === 'ok' ? read.events.length : -1, 3);
  assert.equal(read.kind === 'ok' ? read.cursor : null, 'permissions:3');
});
