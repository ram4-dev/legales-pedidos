import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE_EVENTS } from '../../src/contract/index.ts';
import type { Cursor, EventSource, Event, ManagerEvent, IntakeEvent } from '../../src/contract/index.ts';
import { eventKey, compareEvents, readNew, oneAtATime } from '../../src/reader/index.ts';
import type { Cursors, Sources, ReadEvents } from '../../src/reader/index.ts';
import { fictitiousSource, fictitiousSources } from '../helpers/source.ts';

const fromIntake = EXAMPLE_EVENTS.filter((h): h is IntakeEvent => h.source === 'intake');
const fromManager = EXAMPLE_EVENTS.filter((h): h is ManagerEvent => h.source === 'manager');

function anEvent(source: 'intake' | 'manager'): Event {
  const h = EXAMPLE_EVENTS.find((x) => x.source === source);
  assert.ok(h !== undefined);
  return h;
}

test('CA-N1: readNew reads the requested sources from null, returns events per source and the new cursors', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  const position: string[] = [];
  const spy = <H extends Event>(name: string, source: EventSource<H>): EventSource<H> => ({
    readSince: (since) => { position.push(name); return source.readSince(since); },
  });
  const r = await readNew({ manager: spy('manager', f.manager), intake: spy('intake', f.intake) }, ['intake', 'manager'], { intake: null, manager: null });
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.deepEqual(position, ['intake', 'manager']);
  assert.deepEqual(r.events.intake, fromIntake);
  assert.deepEqual(r.events.manager, fromManager);
  assert.equal(r.events.intake.length, 5);
  assert.equal(r.events.manager.length, 4);
  assert.deepEqual(r.cursors, { intake: 'intake:5', manager: 'manager:4' });
  assert.deepEqual(f.intake.calls, [null]);
  assert.deepEqual(f.manager.calls, [null]);
  assert.deepEqual(f.permissions.calls, []);
  const reversed: string[] = [];
  const g = fictitiousSources(EXAMPLE_EVENTS);
  await readNew({ manager: spy('manager', g.manager), intake: spy('intake', g.intake) }, ['manager', 'intake'], { intake: null, manager: null });
  reversed.push(...position.slice(2));
  assert.deepEqual(reversed, ['manager', 'intake']);
});

test('CA-N1: with nothing new it returns the given cursor, and with null and no events it leaves null', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  const noNews = await readNew(f, ['intake', 'manager', 'permissions'], { intake: 'intake:5', manager: 'manager:4', permissions: 'permissions:2' });
  assert.deepEqual(noNews, {
    kind: 'ok', events: { intake: [], manager: [], permissions: [] }, cursors: { intake: 'intake:5', manager: 'manager:4', permissions: 'permissions:2' },
  });
  const partial = await readNew(f, ['intake'], { intake: 'intake:3' });
  assert.equal(partial.kind, 'ok');
  if (partial.kind === 'ok') {
    assert.deepEqual(partial.events.intake.map((h) => h.id), ['intake:4', 'intake:5']);
    assert.deepEqual(partial.cursors, { intake: 'intake:5' });
  }
  const empty = await readNew(fictitiousSources(), ['intake', 'manager', 'permissions'], { intake: null, manager: null, permissions: null });
  assert.deepEqual(empty, {
    kind: 'ok', events: { intake: [], manager: [], permissions: [] }, cursors: { intake: null, manager: null, permissions: null },
  });
});

test('CA-N1: Sources, Cursors and ReadEvents require exactly the requested sources (typecheck)', () => {
  const intake = fictitiousSource<IntakeEvent>('intake');
  const manager = fictitiousSource<ManagerEvent>('manager');
  const well: ReadEvents<'intake'> = { intake: [] };
  // @ts-expect-error ReadEvents<'intake'> has no manager key
  const rest: ReadEvents<'intake'> = { intake: [], manager: [] };
  // @ts-expect-error Sources<'intake' | 'manager'> requires the manager source
  const managerMissing: Sources<'intake' | 'manager'> = { intake };
  const complete: Sources<'intake' | 'manager'> = { intake, manager };
  // @ts-expect-error Cursors<'intake'> has no manager key
  const restCursors: Cursors<'intake'> = { intake: null, manager: null };
  const goodCursors: Cursors<'intake'> = { intake: 'intake:1' };
  assert.deepEqual([well, rest, managerMissing, complete, restCursors, goodCursors].length, 6);
});

test('CA-N2: eventKey uses the id, except for the Manager, which uses requestId and commandId', () => {
  const [i1] = fromIntake;
  const [g1, g2] = fromManager;
  const p1 = EXAMPLE_EVENTS.find((h) => h.source === 'permissions');
  assert.ok(i1 !== undefined && g1 !== undefined && g2 !== undefined && p1 !== undefined);
  assert.equal(eventKey(i1), 'intake:1');
  assert.equal(eventKey(p1), 'permissions:1');
  assert.equal(eventKey(g1), 'manager|P-0004|intake:5');
  assert.notEqual(eventKey(g1), eventKey(g2));
  const reemitted: ManagerEvent = { ...g1, id: 'manager:99' };
  assert.equal(eventKey(reemitted), eventKey(g1));
  assert.notEqual(eventKey({ ...g1, requestId: 'P-0005' }), eventKey(g1));
  assert.notEqual(eventKey({ ...g1, commandId: 'other' }), eventKey(g1));
});

test('CA-N2: compareEvents sorts by instant, source and number, not by text', () => {
  const at = '2026-12-01T09:00:00.000Z';
  assert.ok(compareEvents({ at, id: 'intake:10' }, { at, id: 'intake:9' }) > 0);
  assert.ok(compareEvents({ at, id: 'intake:9' }, { at, id: 'intake:10' }) < 0);
  assert.equal(compareEvents({ at, id: 'intake:3' }, { at, id: 'intake:3' }), 0);
  // same instant with another UTC offset: the instant is compared, not the text
  const sameInstant = '2026-12-01T06:00:00.000-03:00';
  assert.equal(compareEvents({ at, id: 'intake:1' }, { at: sameInstant, id: 'intake:1' }), 0);
  assert.ok(compareEvents({ at, id: 'intake:2' }, { at: sameInstant, id: 'intake:1' }) > 0);
  assert.ok(compareEvents({ at: '2026-12-01T08:59:59.000Z', id: 'permissions:9' }, { at: sameInstant, id: 'intake:1' }) < 0);
  assert.ok(compareEvents({ at: '2026-12-01T10:00:00.000+02:00', id: 'permissions:9' }, { at, id: 'intake:1' }) < 0);
  // same instant, different sources: intake, manager, permissions, even if the number is higher
  assert.ok(compareEvents({ at, id: 'intake:50' }, { at, id: 'manager:1' }) < 0);
  assert.ok(compareEvents({ at, id: 'manager:50' }, { at, id: 'permissions:1' }) < 0);
  assert.ok(compareEvents({ at, id: 'permissions:1' }, { at, id: 'intake:50' }) > 0);
  const ids: Cursor[] = ['permissions:1', 'intake:10', 'manager:2', 'intake:9', 'manager:10'];
  const sorted = ids.map((id) => ({ at, id })).sort(compareEvents).map((x) => x.id);
  assert.deepEqual(sorted, ['intake:9', 'intake:10', 'manager:2', 'manager:10', 'permissions:1']);
});

test('CA-N3: readNew returns invalid_cursor with the source, also for a cursor from another source, and returns no events', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  const fromOtherSource = await readNew(f, ['intake', 'manager'], { intake: 'manager:1', manager: null });
  assert.deepEqual(fromOtherSource, { kind: 'invalid_cursor', source: 'intake' });
  assert.deepEqual(f.manager.calls, [], 'does not read the other sources');
  const later = await readNew(f, ['intake', 'manager'], { intake: 'intake:6', manager: null });
  assert.deepEqual(later, { kind: 'invalid_cursor', source: 'intake' });
  const malformed = await readNew(f, ['intake', 'manager'], { intake: 'intake:05', manager: null });
  assert.deepEqual(malformed, { kind: 'invalid_cursor', source: 'intake' });
  const inSecond = await readNew(f, ['intake', 'manager'], { intake: 'intake:5', manager: 'manager:9' });
  assert.deepEqual(inSecond, { kind: 'invalid_cursor', source: 'manager' });
});

test('CA-N4: readNew rejects events from another source, with a foreign id, an invalid date or an unknown action, without returning the event', async () => {
  const intake = anEvent('intake') as IntakeEvent;
  const manager = anEvent('manager') as ManagerEvent;
  const broken: readonly (readonly [string, unknown])[] = [
    ['other source', { ...intake, source: 'manager' }],
    ['id from another source', { ...intake, id: 'manager:1' }],
    ['id without number', { ...intake, id: 'intake:one' }],
    ['zero id', { ...intake, id: 'intake:0' }],
    ['id that is not text', { ...intake, id: 7 }],
    ['invalid date', { ...intake, at: 'DATE_TRAP' }],
    ['date that is not text', { ...intake, at: 20261201 }],
    ['unknown action', { ...intake, action: 'ACTION_TRAP' }],
    ['inherited action', { ...intake, action: 'constructor' }],
    ['action from another source', { ...intake, action: 'taken' }],
  ];
  for (const [name, brokenOne] of broken) {
    const f = fictitiousSources();
    f.intake.add(intake, brokenOne as IntakeEvent);
    f.manager.add(manager);
    const r = await readNew(f, ['intake', 'manager'], { intake: null, manager: null });
    assert.deepEqual(r, { kind: 'invalid_event', source: 'intake' }, name);
    assert.doesNotMatch(JSON.stringify(r), /TRAP|P-0004/, name);
  }
  const fromBrokenManager = [
    { ...manager, action: 'proto' }, { ...manager, action: '__proto__' }, { ...manager, action: 'access_allowed' },
    { ...manager, at: 'DATE_TRAP' }, { ...manager, source: 'intake' },
  ];
  for (const brokenOne of fromBrokenManager) {
    const f = fictitiousSources(EXAMPLE_EVENTS);
    f.manager.add(brokenOne as ManagerEvent);
    const r = await readNew(f, ['intake', 'manager', 'permissions'], { intake: null, manager: null, permissions: null });
    assert.deepEqual(r, { kind: 'invalid_event', source: 'manager' });
  }
  const f = fictitiousSources(EXAMPLE_EVENTS);
  f.permissions.add({ id: 'TRAP_ID', source: 'permissions', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0004', user: null, action: 'access_allowed' });
  assert.deepEqual(await readNew(f, ['permissions'], { permissions: null }), { kind: 'invalid_event', source: 'permissions' });
  const valid = await readNew(fictitiousSources(EXAMPLE_EVENTS), ['intake', 'manager', 'permissions'], { intake: null, manager: null, permissions: null });
  assert.equal(valid.kind, 'ok');
});

test('CA-N5: oneAtATime returns the same promise while one is running and runs again afterwards, even after a rejection', async () => {
  let runs = 0;
  let finish: (v: number) => void = () => undefined;
  let fail = false;
  const f = (): Promise<number> => {
    runs += 1;
    if (fail) return Promise.reject(new Error('x'));
    return new Promise<number>((resolve) => { finish = resolve; });
  };
  const g = oneAtATime(f);
  const a = g();
  const b = g();
  assert.equal(a, b);
  assert.equal(runs, 1);
  finish(7);
  assert.equal(await a, 7);
  const c = g();
  assert.notEqual(c, a);
  assert.equal(runs, 2);
  finish(8);
  assert.equal(await c, 8);
  fail = true;
  const d = g();
  const e = g();
  assert.equal(d, e);
  await assert.rejects(d, /x/);
  assert.equal(runs, 3);
  fail = false;
  const h = g();
  assert.equal(runs, 4);
  finish(9);
  assert.equal(await h, 9);
});

test('CA-N5: readNew propagates the source rejection', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  f.manager.failure = new Error('the source went down');
  await assert.rejects(readNew(f, ['intake', 'manager'], { intake: null, manager: null }), (e: unknown) => e === f.manager.failure);
  f.manager.failure = null;
  const r = await readNew(f, ['intake', 'manager'], { intake: null, manager: null });
  assert.equal(r.kind, 'ok');
});

test('CA-U26: readNew accepts permissions events with action listing', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  f.permissions.add({ id: 'permissions:9', source: 'permissions', at: '2026-12-01T09:30:00.000Z', user: 'carla', action: 'listing', count: 2 });
  const r = await readNew(f, ['permissions'], { permissions: null });
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.deepEqual(r.events.permissions.at(-1), { id: 'permissions:9', source: 'permissions', at: '2026-12-01T09:30:00.000Z', user: 'carla', action: 'listing', count: 2 });
});
