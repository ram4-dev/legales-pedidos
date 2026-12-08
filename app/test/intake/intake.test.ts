import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message } from './helpers.ts';
import type { Attachment, IncomingMessage, IntakeResult } from '../../src/intake/types.ts';
import { advance, processInbox } from '../../src/intake/intake.ts';
import { openBaseInMemory, formatId, readResult, RepoSqlite } from '../../src/intake/base.ts';

// An empty in-memory database, like the one processInbox uses, to test advance batch by batch.
function base() {
  const db = openBaseInMemory();
  return { repo: new RepoSqlite(db), result: () => readResult(db, ':memory:'), close: () => db.close() };
}

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test', S = 'sofia.paz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const at = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const att = (sha256: string): Attachment => ({ name: `${sha256}.pdf`, mimeType: 'application/pdf', sha256, bytes: 1 });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_C02 = 'Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';
const T_C05 = 'Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?';
const T_EPSILON = 'Contrato con proveedor Epsilon Catering S.R.L. para ofrecer catering en eventos internos';

const m01 = (extra: Partial<IncomingMessage> = {}) =>
  message({ sourceId: 'm01@empresa.test', receivedAt: at(0), body: T_M01, ...extra });

const actionsOf = (r: IntakeResult, requestId: string) =>
  r.events.filter((x) => x.requestId === requestId).map((x) => x.action);

test('CA-7: formatId and empty input', () => {
  assert.equal(formatId(1), 'P-0001');
  assert.equal(formatId(12), 'P-0012');
  assert.deepEqual(processInbox([]), {
    requests: [], merges: [], possibleDuplicates: [], referrals: [], events: [],
  });
});

test('CA-7, CA-20: a new message creates P-0001 as received, refers it and does not repeat attachments', () => {
  const r = processInbox([m01({ attachments: [att('x'), att('x')] })]);
  const p = r.requests[0];
  assert.ok(p);
  assert.equal(p.id, 'P-0001');
  assert.equal(p.status, 'received');
  assert.deepEqual(p.requesters, [L]);
  assert.deepEqual(p.messages, ['m01@empresa.test']);
  assert.equal(p.attachments.length, 1);
  assert.deepEqual(r.events.map((x) => x.action), ['request_created', 'referred_to_triage']);
  assert.deepEqual(r.referrals, [{ requestId: 'P-0001', type: 'nda', at: at(0) }]);
});

test('CA-7: chronological order, repeats ignored and input untouched', () => {
  const late = message({ sourceId: 'b@empresa.test', receivedAt: at(20), body: 'Contrato de servicio con Limpiezas Sur S.R.L.' });
  const early = message({ sourceId: 'a@empresa.test', receivedAt: at(5), body: T_M01 });
  const entry = [late, early];
  const copy = structuredClone(entry);
  const r = processInbox(entry);
  assert.deepEqual(entry, copy);
  assert.deepEqual(r.requests.map((p) => [p.id, p.messages[0]]), [['P-0001', 'a@empresa.test'], ['P-0002', 'b@empresa.test']]);
  const single = processInbox([early]);
  const double = processInbox([early, { ...early }]);
  assert.equal(double.events.length, single.events.length);
  assert.equal(double.requests.length, 1);
});

test('CA-11: an incomplete request emits incomplete_request with what is missing; the Intake writes no notices (that belongs to Notifications)', () => {
  const r = processInbox([message({
    sourceId: 'm02@empresa.test', sender: MR, receivedAt: at(0),
    body: 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Para tener las oficinas limpias',
  })]);
  assert.equal(r.requests[0]?.status, 'incomplete');
  const ev = r.events.find((x) => x.action === 'incomplete_request');
  assert.deepEqual(ev?.detail, { fields: ['term'] });
  assert.equal(ev?.requestId, 'P-0001');
  assert.equal(ev?.at, at(0));
  assert.equal(r.events.filter((x) => x.action === 'incomplete_request').length, 1);
  assert.ok(!('notices' in r));
});

test('CA-12, CA-20: the reply in the thread completes the data and refers only once', () => {
  const source = message({
    sourceId: 'm02@empresa.test', sender: L, receivedAt: at(0),
    body: 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Para tener las oficinas limpias',
  });
  const resp = message({ sourceId: 'r1@empresa.test', sender: L, receivedAt: at(10), sourceThread: ['m02@empresa.test'], body: 'Plazo: 6 meses' });
  const r = processInbox([source, resp]);
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0]?.status, 'received');
  const fresh = r.events.filter((x) => x.at === at(10));
  assert.deepEqual(fresh.map((x) => x.action), ['message_associated', 'data_completed', 'referred_to_triage']);
  assert.deepEqual(fresh[0]?.detail, { sourceId: 'r1@empresa.test', channel: 'email', requester: L, reason: 'thread', confidence: 1 });
  assert.deepEqual(fresh[1]?.detail, { sourceId: 'r1@empresa.test', reason: 'thread', fields: ['term'] });
  assert.equal(r.referrals.length, 1);
});

test('CA-9, CA-15: unknown, and the reply in the thread reclassifies it', () => {
  const c05 = message({ channel: 'chat', sourceId: 'chat:c05', receivedAt: at(0), body: T_C05 });
  const initial = processInbox([c05]);
  assert.equal(initial.requests[0]?.type, 'unknown');
  assert.deepEqual(initial.requests[0]?.missing, ['type']);
  assert.equal(initial.events.filter((x) => x.action === 'incomplete_request').length, 1);

  const resp = message({
    channel: 'chat', sourceId: 'chat:c06', receivedAt: at(10), sourceThread: ['chat:c05'],
    body: 'Es un NDA para compartir el modelo de datos',
  });
  const r = processInbox([c05, resp]);
  const p = r.requests[0];
  assert.equal(p?.type, 'nda');
  assert.equal(p?.status, 'received');
  assert.equal(p?.fields.counterparty, 'Omega Datos S.A.');
  const dc = r.events.find((x) => x.action === 'data_completed');
  assert.deepEqual(dc?.detail, { sourceId: 'chat:c06', reason: 'thread', fields: ['type', 'purpose'] });
});

test('CA-15: does not overwrite the counterparty or change a known type', () => {
  const source = message({ sourceId: 'o@empresa.test', receivedAt: at(0), body: 'NDA con Acme Logística S.A.' });
  const resp = message({
    sourceId: 'r@empresa.test', receivedAt: at(10), sourceThread: ['o@empresa.test'],
    body: 'Contraparte: Beta Transportes S.A.\nContrato de servicio con proveedor',
  });
  const p = processInbox([source, resp]).requests[0];
  assert.equal(p?.fields.counterparty, 'Acme Logística S.A.');
  assert.equal(p?.type, 'nda');
});

test('CA-15: incomplete_request only when the missing fields change', () => {
  const source = message({ sourceId: 'o@empresa.test', sender: MR, receivedAt: at(0), body: T_EPSILON });
  const r1 = message({ sourceId: 'r1@empresa.test', sender: MR, receivedAt: at(10), sourceThread: ['o@empresa.test'], body: 'Plazo: 6 meses' });
  const r2 = message({ sourceId: 'r2@empresa.test', sender: MR, receivedAt: at(20), sourceThread: ['o@empresa.test'], body: 'Gracias, quedo atento' });
  const base = processInbox([source]);
  assert.deepEqual(base.requests[0]?.missing, ['service_scope', 'term']);
  const r = processInbox([source, r1, r2]);
  const e1 = r.events.filter((x) => x.at === at(10));
  assert.deepEqual(e1.find((x) => x.action === 'incomplete_request')?.detail, { fields: ['service_scope'] });
  assert.equal(r.events.filter((x) => x.action === 'incomplete_request').length, 2);
  assert.equal(r.events.filter((x) => x.at === at(20)).map((x) => x.action).join(), 'message_associated');
});

test('CA-14a, CA-15: whoever replies in someone else\'s thread is added as a requester and incomplete_request comes out only when the missing fields change', () => {
  const source = message({ sourceId: 'o@empresa.test', sender: MR, receivedAt: at(0), body: T_EPSILON });
  const ana = message({ channel: 'chat', sourceId: 'chat:a', sender: A, receivedAt: at(10), sourceThread: ['o@empresa.test'], body: '¿En qué quedó el pedido?' });
  const r = processInbox([source, ana]);
  assert.equal(r.requests.length, 1);
  assert.deepEqual(r.requests[0]?.requesters, [MR, A]);
  const fresh = r.events.filter((x) => x.at === at(10));
  assert.deepEqual(fresh.map((x) => x.action), ['message_associated', 'requester_added']);
  assert.deepEqual(fresh[1]?.detail, { requester: A, reason: 'thread', confidence: 1 });
  assert.deepEqual(r.merges, [{ requestId: 'P-0001', sourceId: 'chat:a', reason: 'thread', confidence: 1 }]);
  assert.equal(r.events.filter((x) => x.action === 'incomplete_request').length, 1);

  const fromMartin = message({ sourceId: 'r@empresa.test', sender: MR, receivedAt: at(20), sourceThread: ['o@empresa.test'], body: 'Plazo: 6 meses' });
  const r2 = processInbox([source, ana, fromMartin]);
  assert.deepEqual(r2.events.filter((x) => x.at === at(20)).map((x) => x.action), ['message_associated', 'data_completed', 'incomplete_request']);
  assert.deepEqual(r2.events.filter((x) => x.action === 'incomplete_request').at(-1)?.detail, { fields: ['service_scope'] });
  assert.deepEqual(r2.requests[0]?.requesters, [MR, A]);   // Notifications tells both, each through their own channel
});

test('CA-14a: the thread wins over an exact duplicate of another request', () => {
  const p1 = message({ sourceId: 'm01@empresa.test', sender: L, receivedAt: at(0), body: T_M01 });
  const p2 = message({ sourceId: 'm02@empresa.test', sender: MR, receivedAt: at(1), body: T_M02 });
  const ana = message({ sourceId: 'a@empresa.test', sender: A, receivedAt: at(10), sourceThread: ['m01@empresa.test'], body: T_M02 });
  const r = processInbox([p1, p2, ana]);
  assert.equal(r.requests.length, 2);
  assert.deepEqual(r.requests[0]?.requesters, [L, A]);
  assert.deepEqual(r.requests[1]?.requesters, [MR]);
  assert.deepEqual(r.requests[1]?.messages, ['m02@empresa.test']);
  assert.deepEqual(r.possibleDuplicates, []);
});

test('CA-14b: someone else\'s ID with no similarity creates an unknown request without adding anyone', () => {
  const m12 = message({ sourceId: 'm12@empresa.test', sender: A, receivedAt: at(10), subject: 'Consulta P-0001', body: '¿En qué quedó el pedido?' });
  const r = processInbox([m01(), m12]);
  assert.equal(r.requests[1]?.id, 'P-0002');
  assert.equal(r.requests[1]?.type, 'unknown');
  assert.deepEqual(r.merges, []);
  assert.deepEqual(r.requests[0]?.requesters, [L]);
});

test('CA-14b, CA-17: someone else\'s ID with duplicate text merges as a duplicate and adds the writer', () => {
  const ana = message({ sourceId: 'a@empresa.test', sender: A, receivedAt: at(10), subject: 'P-0001', body: T_C01 });
  const r = processInbox([m01(), ana]);
  assert.equal(r.requests.length, 1);
  const f = r.merges[0];
  assert.equal(f?.reason, 'duplicate');
  const ev = r.events.find((x) => x.action === 'requester_added');
  assert.deepEqual(ev?.detail, { requester: A, reason: 'duplicate', confidence: f?.confidence });
});

test('CA-16: a duplicate from the same requester creates no request and adds no requester', () => {
  const c01 = message({ channel: 'chat', sourceId: 'chat:c01', receivedAt: at(10), body: T_C01 });
  const r = processInbox([m01(), c01]);
  assert.equal(r.requests.length, 1);
  assert.equal(r.merges.length, 1);
  assert.equal(r.merges[0]?.reason, 'duplicate');
  assert.deepEqual(r.requests[0]?.requesters, [L]);
  assert.equal(r.events.some((x) => x.action === 'requester_added'), false);
});

test('CA-17: a duplicate from another person adds them right after message_associated', () => {
  const m02 = message({ sourceId: 'm02@empresa.test', sender: MR, receivedAt: at(0), body: T_M02 });
  const c02 = message({ channel: 'chat', sourceId: 'chat:c02', sender: S, receivedAt: at(10), body: T_C02 });
  const r = processInbox([m02, c02]);
  assert.deepEqual(r.requests[0]?.requesters, [MR, S]);
  const actions = r.events.filter((x) => x.at === at(10)).map((x) => x.action);
  assert.deepEqual(actions.slice(0, 2), ['message_associated', 'requester_added']);
});

test('CA-18: the gray zone creates a request with possible_duplicate and does not touch the candidate', () => {
  const m07 = message({ sourceId: 'm07@empresa.test', sender: D, receivedAt: at(10), body: T_M07 });
  const r = processInbox([m01(), m07]);
  assert.equal(r.requests[1]?.id, 'P-0002');
  assert.deepEqual(actionsOf(r, 'P-0002'), ['request_created', 'possible_duplicate', 'referred_to_triage']);
  assert.deepEqual(r.events.find((x) => x.action === 'possible_duplicate')?.detail,
    { sourceId: 'm07@empresa.test', candidate: 'P-0001', confidence: 0.45 });
  assert.deepEqual(r.possibleDuplicates[0],
    { requestId: 'P-0002', candidate: 'P-0001', sourceId: 'm07@empresa.test', confidence: 0.45 });
  assert.deepEqual(r.requests[0]?.requesters, [L]);
  assert.equal(r.requests[0]?.messages.length, 1);
});

test('CA-20: a single referral even if more messages merge', () => {
  const c01 = message({ sourceId: 'c01@empresa.test', receivedAt: at(10), body: T_C01 });
  const resp = message({ sourceId: 'r@empresa.test', receivedAt: at(20), sourceThread: ['m01@empresa.test'], body: 'Gracias' });
  const r = processInbox([m01(), c01, resp]);
  assert.equal(r.requests.length, 1);
  assert.equal(r.merges.length, 2);
  assert.equal(r.referrals.length, 1);
  assert.equal(r.events.filter((x) => x.action === 'referred_to_triage').length, 1);
});

test('CA-21: actor, date and exact keys of each event in a chained run', () => {
  const entry = [
    m01(),
    message({ sourceId: 'm02@empresa.test', sender: MR, receivedAt: at(1), body: T_EPSILON }),
    message({ sourceId: 'a@empresa.test', sender: A, receivedAt: at(2), sourceThread: ['m02@empresa.test'], body: 'Plazo: 6 meses' }),
    message({ channel: 'chat', sourceId: 'chat:c01', receivedAt: at(3), body: T_C01 }),
    message({ sourceId: 'm07@empresa.test', sender: D, receivedAt: at(4), body: T_M07 }),
    message({ channel: 'chat', sourceId: 'chat:c05', sender: S, receivedAt: at(5), body: T_C05 }),
    message({ channel: 'chat', sourceId: 'chat:c06', sender: S, receivedAt: at(6), sourceThread: ['chat:c05'], body: 'Es un NDA para compartir el modelo de datos' }),
    message({ sourceId: 'm12@empresa.test', sender: A, receivedAt: at(7), subject: 'Consulta P-0001', body: '¿En qué quedó el pedido?' }),
    message({ sourceId: 'x@empresa.test', sender: A, receivedAt: at(8), subject: 'P-0001', body: T_C01 }),
  ];
  const r = processInbox(entry);
  const dates = new Set(entry.map((x) => x.receivedAt));
  const keys: Record<string, string[]> = {
    request_created: ['channel', 'requester', 'sourceId', 'type'],
    possible_duplicate: ['candidate', 'confidence', 'sourceId'],
    incomplete_request: ['fields'],
    referred_to_triage: ['type'],
    message_associated: ['channel', 'confidence', 'reason', 'requester', 'sourceId'],
    requester_added: ['confidence', 'reason', 'requester'],
    data_completed: ['fields', 'reason', 'sourceId'],
  };
  const views = new Set<string>();
  for (const ev of r.events) {
    views.add(ev.action);
    assert.equal(ev.actor, 'intake');
    assert.ok(dates.has(ev.at));
    assert.deepEqual(Object.keys(ev.detail).sort(), keys[ev.action]);
    for (const v of Object.values(ev.detail)) assert.notEqual(v, undefined);
  }
  assert.deepEqual([...views].sort(), Object.keys(keys).sort());
});

test('CA-S6: advance returns one step per message in chronological order, with requestId or already_processed', () => {
  const late = message({ sourceId: 'b@empresa.test', receivedAt: at(20), body: 'Contrato de servicio con Limpiezas Sur S.R.L.' });
  const early = message({ sourceId: 'a@empresa.test', receivedAt: at(5), body: T_M01 });
  const b = base();
  const steps = advance(b.repo, [late, early, { ...early }]);
  b.close();
  assert.deepEqual(
    steps.map((p) => (p.kind === 'processed' ? [p.kind, p.sourceId, p.requestId] : [p.kind, p.sourceId])),
    [['processed', 'a@empresa.test', 'P-0001'], ['already_processed', 'a@empresa.test'], ['processed', 'b@empresa.test', 'P-0002']],
  );
});

test('CA-S8: a batch on a database with data continues the numbering and does not refer again', () => {
  const b = base();
  advance(b.repo, [m01()]);
  assert.equal(b.result().referrals.length, 1);
  const other = message({ sourceId: 'b@empresa.test', receivedAt: at(20), body: T_M02 });
  const resp = message({ sourceId: 'r@empresa.test', sender: MR, receivedAt: at(30), sourceThread: ['m01@empresa.test'], body: 'Gracias' });
  const steps = advance(b.repo, [other, resp]);
  assert.equal(steps[0]?.kind === 'processed' && steps[0].requestId, 'P-0002');
  assert.equal(steps[1]?.kind === 'processed' && steps[1].requestId, 'P-0001');
  const r = b.result();
  assert.deepEqual(r.referrals.map((d) => d.requestId).sort(), ['P-0001', 'P-0002']);
  assert.equal(r.referrals.filter((d) => d.requestId === 'P-0001').length, 1);
  b.close();
});

test('a batch split in two gives the same as a single one, if they arrive in order', () => {
  const all = [
    m01(),
    message({ sourceId: 'b@empresa.test', receivedAt: at(20), body: T_M02 }),
    message({ sourceId: 'c@empresa.test', sender: MR, channel: 'chat', receivedAt: at(30), body: T_C01 }),
    message({ sourceId: 'd@empresa.test', sender: S, receivedAt: at(40), body: T_C02 }),
  ];
  const b = base();
  advance(b.repo, all.slice(0, 2));
  advance(b.repo, all.slice(2));
  assert.equal(JSON.stringify(b.result()), JSON.stringify(processInbox(all)));
  b.close();
});

test('CA-S16: processInbox does not change the input and two runs give the same', () => {
  const entry = Object.freeze([
    Object.freeze(message({ sourceId: 'b@empresa.test', receivedAt: at(20), body: T_M02 })),
    Object.freeze(m01()),
    Object.freeze(message({ sourceId: 'c@empresa.test', sender: MR, channel: 'chat', receivedAt: at(30), body: T_C01 })),
  ]);
  assert.equal(JSON.stringify(processInbox(entry)), JSON.stringify(processInbox(entry)));
});
