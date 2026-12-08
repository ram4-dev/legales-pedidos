import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inMemory, message } from './helpers.ts';
import type { RequestView } from './helpers.ts';
import type { IncomingMessage } from '../../src/intake/types.ts';
import { MERGE_THRESHOLD } from '../../src/intake/similarity.ts';
import { associate } from '../../src/intake/associate.ts';

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const at = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const view = (p: Partial<RequestView> & { id: string; messages: IncomingMessage[] }): RequestView =>
  ({ type: 'nda', requesters: [L], hashes: new Set(), ...p });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';

const m01 = message({ sourceId: 'm01@empresa.test', receivedAt: at(0), body: T_M01 });
const m02 = message({ sourceId: 'm02@empresa.test', sender: MR, receivedAt: at(0), body: T_M02 });
const p1 = view({ id: 'P-0001', messages: [m01], counterparty: 'Acme Logística S.A.' });
const p2 = view({ id: 'P-0002', type: 'supplier', requesters: [MR], messages: [m02], counterparty: 'Limpiezas Sur S.R.L.' });
const chatP = view({
  id: 'P-0003', type: 'unknown',
  messages: [message({ channel: 'chat', sourceId: 'chat:c05', body: 'Tengo que firmar algo' })],
});

test('CA-12: a thread from an existing requester associates with confidence 1', () => {
  const m = message({ sender: L, sourceThread: ['m01@empresa.test'], receivedAt: at(10), body: 'Plazo: 6 meses' });
  assert.deepEqual(associate(m, inMemory([p1])), { kind: 'existing', requestId: 'P-0001', reason: 'thread', confidence: 1 });
});

test('CA-12: References with several ids and a chat with a thread associate by thread', () => {
  const r = message({ sourceThread: ['x@empresa.test', 'm01@empresa.test'], receivedAt: at(10) });
  assert.deepEqual(associate(r, inMemory([p1])), { kind: 'existing', requestId: 'P-0001', reason: 'thread', confidence: 1 });
  const c = message({ channel: 'chat', sourceId: 'chat:c06', sourceThread: ['chat:c05'], receivedAt: at(10) });
  assert.deepEqual(associate(c, inMemory([p1, chatP])), { kind: 'existing', requestId: 'P-0003', reason: 'thread', confidence: 1 });
});

test('CA-14a: the thread also associates someone who is not a requester', () => {
  const m = message({ sender: A, sourceThread: ['m01@empresa.test'], receivedAt: at(10), body: 'Hola' });
  assert.deepEqual(associate(m, inMemory([p1])), { kind: 'existing', requestId: 'P-0001', reason: 'thread', confidence: 1 });
});

test('CA-14a: the thread wins over the ID', () => {
  const m = message({ sender: MR, subject: 'P-0002 datos', sourceThread: ['m01@empresa.test'], receivedAt: at(10) });
  assert.deepEqual(associate(m, inMemory([p1, p2])), { kind: 'existing', requestId: 'P-0001', reason: 'thread', confidence: 1 });
});

test('CA-14a: the thread wins over the duplicate', () => {
  const m = message({ sender: A, sourceThread: ['m01@empresa.test'], receivedAt: at(10), body: T_M02 });
  assert.deepEqual(associate(m, inMemory([p1, p2])), { kind: 'existing', requestId: 'P-0001', reason: 'thread', confidence: 1 });
});

test('CA-14a: with a thread in two requests, the one created first wins', () => {
  const m = message({ sender: A, sourceThread: ['m02@empresa.test', 'm01@empresa.test'], receivedAt: at(10) });
  assert.deepEqual(associate(m, inMemory([p1, p2])), { kind: 'existing', requestId: 'P-0001', reason: 'thread', confidence: 1 });
});

test('CA-13: ID in subject, in body and in lowercase, from a requester', () => {
  const expected = { kind: 'existing', requestId: 'P-0002', reason: 'id_in_subject', confidence: 1 };
  assert.deepEqual(associate(message({ sender: MR, subject: 'P-0002 datos del NDA', receivedAt: at(10) }), inMemory([p1, p2])), expected);
  assert.deepEqual(associate(message({ sender: MR, body: 'Sobre P-0002: ya está', receivedAt: at(10) }), inMemory([p1, p2])), expected);
  assert.deepEqual(associate(message({ sender: MR, subject: 'p-0002 datos', receivedAt: at(10) }), inMemory([p1, p2])), expected);
});

test('CA-13: a nonexistent ID is ignored and it moves on to duplicate or new', () => {
  const dup = message({ subject: 'P-9999', body: T_C01, receivedAt: at(60) });
  const r = associate(dup, inMemory([p1]));
  assert.equal(r.kind, 'existing');
  assert.equal(r.kind === 'existing' && r.reason, 'duplicate');
  assert.deepEqual(associate(message({ subject: 'P-9999', body: 'Otra cosa distinta', receivedAt: at(60) }), inMemory([p1])), { kind: 'fresh' });
});

test('CA-14b: the ID of someone else\'s request with no similarity gives exactly a new request', () => {
  const m12 = message({ sender: A, subject: 'Consulta P-0001', body: '¿En qué quedó el pedido?', receivedAt: at(60) });
  assert.deepEqual(associate(m12, inMemory([p1])), { kind: 'fresh' });
});

test('CA-14b: someone else\'s ID with duplicate text goes on to normal detection', () => {
  const m = message({ sender: A, subject: 'P-0001', body: T_C01, receivedAt: at(60) });
  const r = associate(m, inMemory([p1]));
  assert.ok(r.kind === 'existing' && r.reason === 'duplicate' && r.confidence >= MERGE_THRESHOLD);
});

test('CA-13: with two IDs, the one for the request the sender is a requester of wins', () => {
  const m = message({ sender: MR, body: 'P-0001 y P-0002', receivedAt: at(10) });
  assert.deepEqual(associate(m, inMemory([p1, p2])), { kind: 'existing', requestId: 'P-0002', reason: 'id_in_subject', confidence: 1 });
});

test('CA-16: a duplicate above the threshold merges', () => {
  const m = message({ channel: 'chat', body: T_C01, receivedAt: at(60) });
  assert.deepEqual(associate(m, inMemory([p1])), { kind: 'existing', requestId: 'P-0001', reason: 'duplicate', confidence: 0.633 });
});

test('CA-18: the gray zone returns new with a possible duplicate', () => {
  const m = message({ sender: D, body: T_M07, receivedAt: at(60) });
  assert.deepEqual(associate(m, inMemory([p1])), { kind: 'fresh', possibleDuplicate: { candidate: 'P-0001', confidence: 0.45 } });
});

test('CA-18: on a tie, the request created first wins', () => {
  const copy = view({
    id: 'P-0002', messages: [message({ sourceId: 'otro@empresa.test', receivedAt: at(0), body: T_M01 })],
    counterparty: 'Acme Logística S.A.',
  });
  const m = message({ sender: D, body: T_M07, receivedAt: at(60) });
  assert.deepEqual(associate(m, inMemory([p1, copy])), { kind: 'fresh', possibleDuplicate: { candidate: 'P-0001', confidence: 0.45 } });
  assert.deepEqual(associate(m, inMemory([copy, p1])), { kind: 'fresh', possibleDuplicate: { candidate: 'P-0002', confidence: 0.45 } });
});

test('with no requests it gives new, and repeating a call with an ID gives the same', () => {
  const m = message({ sender: MR, subject: 'P-0002 datos', receivedAt: at(10) });
  assert.deepEqual(associate(m, inMemory([])), { kind: 'fresh' });
  const a = associate(m, inMemory([p1, p2]));
  assert.deepEqual(associate(m, inMemory([p1, p2])), a);
  assert.deepEqual(associate(m, inMemory([p1, p2])), a);
  assert.equal(a.kind === 'existing' && a.requestId, 'P-0002');
});
