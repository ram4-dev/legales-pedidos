import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CONTENT_KEYS, INTAKE_EVENT_KEYS } from '../../src/contract/index.ts';
import type { EventSource, IntakeEvent } from '../../src/contract/index.ts';
import { INTAKE_ACTIONS, FIELD_NAMES } from '../../src/contract/index.ts';
import { SRC_INTAKE } from './test-paths.ts';
import { toEvent } from '../../src/intake/events.ts';
import { BaseIncompatible } from '../../src/intake/base.ts';
import { openStore } from '../../src/intake/store.ts';
import type { Store } from '../../src/intake/store.ts';
import type { AuditEvent, IncomingMessage } from '../../src/intake/types.ts';
import { message } from './helpers.ts';

const at = (min: number): string => new Date(Date.UTC(2026, 10, 16, 13, min)).toISOString();
const ANA = 'ana.torres@empresa.test';

// An incomplete NDA that gets completed through the thread and adds a second person.
function batch1(): IncomingMessage[] {
  return [message({ sourceId: 'o@empresa.test', receivedAt: at(0), body: 'NDA con Acme Logística S.A.' })];
}
function batch2(): IncomingMessage[] {
  return [
    message({ sourceId: 'r@empresa.test', receivedAt: at(10), sourceThread: ['o@empresa.test'], body: 'Propósito: compartir el modelo de datos' }),
    message({ sourceId: 'a@empresa.test', sender: ANA, receivedAt: at(20), sourceThread: ['o@empresa.test'], body: '¿En qué quedó el pedido?' }),
  ];
}

function storeWithData(): Store {
  const s = openStore(':memory:');
  s.processNew({ messages: batch1() });
  return s;
}

test('CA-C12: with an empty database, readSince(null) returns ok with no events and a null cursor', async () => {
  const s = openStore(':memory:');
  assert.deepEqual(await s.readSince(null), { kind: 'ok', events: [], cursor: null });
  s.close();
});

test('CA-C12: readSince(null) returns one event per audit event, in order, with cursor = id of the last one', async () => {
  const s = storeWithData();
  s.processNew({ messages: batch2() });
  const events = s.readResult().events;
  const r = await s.readSince(null);
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.ok(events.length >= 5);
  assert.equal(r.events.length, events.length);
  r.events.forEach((h, i) => {
    assert.equal(h.id, `intake:${i + 1}`);
    assert.equal(h.action, events[i]?.action);
    assert.equal(h.requestId, events[i]?.requestId);
    assert.equal(h.at, events[i]?.at);
    assert.equal(h.source, 'intake');
  });
  assert.equal(r.cursor, `intake:${events.length}`);
  s.close();
});

const TABLES = ['messages', 'message_words', 'requests', 'request_attachments', 'merges', 'possible_duplicates', 'referrals', 'events', 'read_errors', 'cursors'];
const tmp = mkdtempSync(join(tmpdir(), 'events-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function dump(path: string): { tables: string; version: unknown } {
  const db = new DatabaseSync(path);
  try {
    return {
      tables: JSON.stringify(TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`).all())),
      version: db.prepare('PRAGMA user_version').get()?.['user_version'],
    };
  } finally {
    db.close();
  }
}

test('CA-C12: readSince does not write to the database and user_version stays at 4', async () => {
  const path = join(tmp, 'no-write.sqlite');
  const s = openStore(path);
  s.processNew({ messages: [...batch1(), ...batch2()] });
  const before = dump(path);
  assert.equal(before.version, 4);
  await s.readSince(null);
  await s.readSince('intake:2');
  await s.readSince('intake:999');
  const after = dump(path);
  s.close();
  assert.deepEqual(after, before);
  assert.equal(after.version, 4);
});

test('CA-C12: the Store satisfies EventSource<IntakeEvent> (typecheck)', () => {
  const s = openStore(':memory:');
  const source: EventSource<IntakeEvent> = s;
  assert.equal(typeof source.readSince, 'function');
  s.close();
});

test('CA-C13: reading from the last cursor returns only what is new', async () => {
  const s = storeWithData();
  const first = await s.readSince(null);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  assert.ok(first.cursor !== null);
  s.processNew({ messages: batch2() });
  const second = await s.readSince(first.cursor);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  const all = await s.readSince(null);
  assert.equal(all.kind, 'ok');
  if (all.kind !== 'ok') return;
  assert.ok(second.events.length > 0);
  assert.deepEqual(second.events, all.events.slice(first.events.length));
  assert.equal(second.cursor, all.cursor);
  assert.deepEqual(second.events.map((h) => h.action).slice(0, 2), ['message_associated', 'data_completed']);
  s.close();
});

test('CA-C13: with nothing new it returns no events and the same cursor, and reading does not consume', async () => {
  const s = storeWithData();
  const first = await s.readSince(null);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  const c = first.cursor;
  assert.ok(c !== null);
  assert.deepEqual(await s.readSince(c), { kind: 'ok', events: [], cursor: c });
  assert.deepEqual(await s.readSince(c), { kind: 'ok', events: [], cursor: c });
  assert.deepEqual(await s.readSince(null), first);
  assert.deepEqual(await s.readSince(null), first);
  s.close();
});

test('CA-C14: a malformed cursor, one from another source or one past the last gives invalid_cursor without rejecting', async () => {
  const s = storeWithData();
  const n = s.readResult().events.length;
  for (const c of ['intake:abc', '', 'intake:0', 'manager:1', 'permissions:1', 'intake:999', `intake:${n + 1}`]) {
    assert.deepEqual(await s.readSince(c), { kind: 'invalid_cursor' }, c);
  }
  assert.equal((await s.readSince(`intake:${n}`)).kind, 'ok');
  s.close();
});

test('CA-C15: events contain no subject, body, field values or attachment names', async () => {
  const attachment = { name: 'ATTACHMENT_TRAP_k5.pdf', mimeType: 'application/pdf', sha256: 'a'.repeat(64), bytes: 10 };
  const s = openStore(':memory:');
  s.processNew({
    messages: [
      message({
        sourceId: 'trampa-o@empresa.test', receivedAt: at(0), subject: 'SUBJECT_TRAP_k1', attachments: [attachment],
        body: 'NDA\nBODY_TRAP_k2\nContraparte: COUNTERPARTY_TRAP_k3 S.A.',
      }),
      message({
        sourceId: 'trampa-r@empresa.test', receivedAt: at(10), sourceThread: ['trampa-o@empresa.test'],
        body: 'Propósito: PURPOSE_TRAP_k4\nObjeto: SCOPE_TRAP_k6\nPlazo: TERM_TRAP_k7',
      }),
      message({ sourceId: 'trampa-a@empresa.test', sender: ANA, receivedAt: at(20), sourceThread: ['trampa-o@empresa.test'], body: 'BODY_TRAP_k8' }),
    ],
  });
  const r = await s.readSince(null);
  s.close();
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  const actions = new Set(r.events.map((h) => h.action));
  for (const a of ['request_created', 'incomplete_request', 'message_associated', 'data_completed', 'requester_added', 'referred_to_triage']) {
    assert.ok(actions.has(a as IntakeEvent['action']), `the scene did not produce ${a}`);
  }
  const json = JSON.stringify(r.events);
  assert.doesNotMatch(json, /TRAP/);
  assert.doesNotMatch(json, /trampa-[ora]@empresa\.test/);
  for (const h of r.events) {
    for (const key of CONTENT_KEYS) assert.equal(key in h, false, `${h.action} has ${key}`);
  }
});

test('CA-C15: each event has exactly the keys of its action and missing/completed are field names', async () => {
  const s = storeWithData();
  s.processNew({ messages: batch2() });
  const r = await s.readSince(null);
  s.close();
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  for (const h of r.events) {
    assert.deepEqual(Object.keys(h).sort(), [...INTAKE_EVENT_KEYS[h.action]].sort(), h.action);
    if (h.action === 'incomplete_request') {
      assert.deepEqual(h.missing, ['purpose']);
      for (const f of h.missing) assert.ok((FIELD_NAMES as readonly string[]).includes(f));
    }
    if (h.action === 'data_completed') {
      assert.deepEqual(h.completed, ['purpose']);
      for (const f of h.completed) assert.ok((FIELD_NAMES as readonly string[]).includes(f));
    }
  }
});

test('CA-C16: toEvent maps the 7 actions with the data of their audit event', () => {
  const ev = (action: AuditEvent['action'], detail: AuditEvent['detail']): AuditEvent =>
    ({ at: at(0), actor: 'intake', requestId: 'P-0001', action, detail });
  const base = { source: 'intake', at: at(0), requestId: 'P-0001' } as const;
  const fields = ['counterparty', 'term'] as const;
  const cases: readonly [number, AuditEvent, IntakeEvent][] = [
    [1, ev('request_created', { sourceId: 'x', channel: 'chat', type: 'nda', requester: 'laura.gomez@empresa.test' }),
      { ...base, id: 'intake:1', action: 'request_created', channel: 'chat', type: 'nda', requester: 'laura.gomez@empresa.test' }],
    [2, ev('message_associated', { sourceId: 'x', channel: 'email', requester: 'ana@empresa.test', reason: 'thread', confidence: 1 }),
      { ...base, id: 'intake:2', action: 'message_associated', channel: 'email', requester: 'ana@empresa.test', reason: 'thread', confidence: 1 }],
    [3, ev('requester_added', { requester: 'ana.torres@empresa.test', reason: 'id_in_subject', confidence: 0.9 }),
      { ...base, id: 'intake:3', action: 'requester_added', requester: 'ana.torres@empresa.test', reason: 'id_in_subject', confidence: 0.9 }],
    [4, ev('incomplete_request', { fields: [...fields] }),
      { ...base, id: 'intake:4', action: 'incomplete_request', missing: ['counterparty', 'term'] }],
    [5, ev('data_completed', { sourceId: 'x', reason: 'duplicate', fields: [...fields] }),
      { ...base, id: 'intake:5', action: 'data_completed', reason: 'duplicate', completed: ['counterparty', 'term'] }],
    [6, ev('referred_to_triage', { type: 'supplier' }),
      { ...base, id: 'intake:6', action: 'referred_to_triage', type: 'supplier' }],
    [7, ev('possible_duplicate', { sourceId: 'x', candidate: 'P-0002', confidence: 0.6 }),
      { ...base, id: 'intake:7', action: 'possible_duplicate', candidate: 'P-0002', confidence: 0.6 }],
  ];
  assert.deepEqual(new Set(cases.map(([, e]) => e.action)), new Set(INTAKE_ACTIONS));
  for (const [position, event, expected] of cases) assert.deepEqual(toEvent(position, event, ':memory:'), expected, event.action);
  // missing and completed are copies, not the audit event's array
  const source = ev('incomplete_request', { fields: ['term'] });
  const h = toEvent(1, source, ':memory:');
  assert.equal(h.action === 'incomplete_request' && h.missing !== source.detail.fields, true);
});

test('CA-C17: an event without a required field, with an unknown action or unreadable JSON rejects with BaseIncompatible and no content in the message', async () => {
  const rows: readonly string[] = [
    JSON.stringify({ at: at(0), actor: 'intake', requestId: 'P-0001', action: 'request_created', detail: { type: 'nda', requester: 'SECRET_s1' } }),
    JSON.stringify({ at: at(0), actor: 'intake', requestId: 'P-0001', action: 'rare_action', detail: { body: 'SECRET_s2' } }),
    '{"cuerpo": "SECRET_s3"',
    JSON.stringify({ at: at(0), actor: 'intake', requestId: 'P-0001', action: 'referred_to_triage', detail: { type: 'unknown', body: 'SECRET_s4' } }),
    JSON.stringify({ at: 7, actor: 'intake', requestId: 'P-0001', action: 'incomplete_request', detail: { fields: ['term'], body: 'SECRET_s5' } }),
    JSON.stringify({ at: at(0), actor: 'intake', requestId: 'P-0001', action: 'incomplete_request', detail: { fields: ['SECRET_s6'] } }),
    'null',
  ];
  let n = 0;
  for (const row of rows) {
    n += 1;
    const path = join(tmp, `corrupt-${n}.sqlite`);
    openStore(path).close();
    const db = new DatabaseSync(path);
    db.prepare('INSERT INTO events (json) VALUES (?)').run(row);
    db.close();
    const s = openStore(path);
    await assert.rejects(s.readSince(null), (err: unknown) => {
      assert.ok(err instanceof BaseIncompatible);
      assert.doesNotMatch(err.message, /SECRET/);
      assert.match(err.message, /events/);
      return true;
    }, row);
    s.close();
  }
});

test('CA-C17: a row whose requestId, candidate, at or requester does not have the expected shape rejects with BaseIncompatible', async () => {
  const ok = { at: at(0), actor: 'intake', requestId: 'P-0001' };
  const rows: readonly string[] = [
    JSON.stringify({ ...ok, requestId: 'SECRETO_p1 texto libre', action: 'referred_to_triage', detail: { type: 'nda' } }),
    JSON.stringify({ ...ok, action: 'possible_duplicate', detail: { candidate: 'SECRETO_p2 con espacios', confidence: 0.5 } }),
    JSON.stringify({ ...ok, at: 'SECRETO_p3 ayer a la tarde', action: 'referred_to_triage', detail: { type: 'nda' } }),
    JSON.stringify({ ...ok, action: 'request_created', detail: { channel: 'chat', type: 'nda', requester: 'SECRETO p4 sin arroba' } }),
    JSON.stringify({ ...ok, action: 'requester_added', detail: { requester: ' secreto_p5@empresa.test ', reason: 'thread', confidence: 1 } }),
  ];
  let n = 0;
  for (const row of rows) {
    n += 1;
    const path = join(tmp, `tampered-${n}.sqlite`);
    openStore(path).close();
    const db = new DatabaseSync(path);
    db.prepare('INSERT INTO events (json) VALUES (?)').run(row);
    db.close();
    const s = openStore(path);
    await assert.rejects(s.readSince(null), (err: unknown) => {
      assert.ok(err instanceof BaseIncompatible);
      assert.doesNotMatch(err.message, /SECRET/);
      return true;
    }, row);
    s.close();
  }
});

test('CA-C17: events the Intake can write (sender with inner spaces, extended year) are read without rejecting', async () => {
  const path = join(tmp, 'legitimate.sqlite');
  openStore(path).close();
  const db = new DatabaseSync(path);
  const row = (e: object): void => { db.prepare('INSERT INTO events (json) VALUES (?)').run(JSON.stringify(e)); };
  row({ at: at(0), actor: 'intake', requestId: 'P-0001', action: 'request_created', detail: { channel: 'chat', type: 'nda', requester: 'ana perez@empresa.test' } });
  row({ at: new Date(Date.UTC(10000, 0, 1)).toISOString(), actor: 'intake', requestId: 'P-0001', action: 'requester_added', detail: { requester: 'beto@', reason: 'thread', confidence: 1 } });
  db.close();
  const s = openStore(path);
  const r = await s.readSince(null);
  s.close();
  assert.equal(r.kind, 'ok');
  assert.equal(r.kind === 'ok' ? r.events.length : -1, 2);
});

test('CA-C5: src/intake/events.ts contains no any or TODO', () => {
  const src = readFileSync(join(SRC_INTAKE, 'events.ts'), 'utf8');
  assert.doesNotMatch(src, /\bany\b/);
  assert.doesNotMatch(src, /TODO/);
});
