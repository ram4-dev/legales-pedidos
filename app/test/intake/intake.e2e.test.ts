import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message } from './helpers.ts';
import type {
  Attachment, EventDetail, Expected, IncomingMessage, FieldName, Request, IntakeResult,
} from '../../src/intake/types.ts';
import { MERGE_THRESHOLD } from '../../src/intake/similarity.ts';
import { processInbox } from '../../src/intake/intake.ts';
import { evaluate } from '../../src/intake/evaluate.ts';

// Module E2E: the 19 rows of the demo inbox (without c08) built in memory, end to end
// through processInbox and evaluate (CA-7 to CA-21 for association and orchestration).

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test', S = 'sofia.paz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const at = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const att = (sha256: string, name: string): Attachment => ({ name, mimeType: 'application/pdf', sha256, bytes: 1 });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_C02 = 'Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses';
const T_M03 = 'Revisar el contrato que nos mandó Gamma Software S.A. por licencias para renovar las licencias de la oficina';
const T_C03 = 'Les paso de nuevo el contrato de Gamma Software S.A. para revisar';
const T_M04 = 'Contrato con proveedor Epsilon Catering S.R.L. para ofrecer catering en eventos internos';
const T_M05 = 'Objeto: catering para eventos\nPlazo: 6 meses';
const T_C04 = 'Necesito un NDA, ¿me ayudan?';
const T_M06 = 'Contraparte: Zeta Seguridad S.A.\nPropósito: compartir los planos del producto nuevo';
const T_C05 = 'Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?';
const T_C06 = 'Es un NDA para compartir el modelo de datos';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';
const T_M08 = 'NDA con Beta Transportes S.A. para evaluar la integración del sistema de envíos';
const T_C07 = 'Contrato de servicio con Acme Logística, para abastecer el laboratorio\nObjeto: transporte de muestras';
const T_M09 = 'Revisar el acuerdo que nos mandó Delta Consultores S.A. para la consultoría de procesos';
const T_M10 = 'Les adjunto el documento que faltaba';
const T_M12 = '¿En qué quedó el pedido?';

const email = (n: string, sender: string, min: number, body: string, extra: Partial<IncomingMessage> = {}) =>
  message({ channel: 'email', sourceId: `${n}@empresa.test`, sender, receivedAt: at(min), body, ...extra });
const chat = (n: string, sender: string, min: number, body: string, extra: Partial<IncomingMessage> = {}) =>
  message({ channel: 'chat', sourceId: `chat:${n}`, sender, receivedAt: at(min), body, ...extra });

const M11_MIN = 10 * 14 * 24 * 6;

// Table order: rows 1 to 19.
function inbox(): IncomingMessage[] {
  return [
    email('m01', L, 10 * 1, T_M01, { subject: 'NDA con Acme' }),
    chat('c01', L, 10 * 2, T_C01),
    email('m02', MR, 10 * 3, T_M02, { subject: 'Contrato de limpieza' }),
    chat('c02', S, 10 * 4, T_C02),
    email('m03', D, 10 * 5, T_M03, { subject: 'Contrato Gamma', attachments: [att('aaa', 'contrato-gamma.pdf')] }),
    chat('c03', D, 10 * 6, T_C03, { attachments: [att('aaa', 'contrato-gamma.pdf')] }),
    email('m04', A, 10 * 7, T_M04, { subject: 'Contrato de catering' }),
    email('m05', A, 10 * 8, T_M05, { subject: 'Re: Contrato de catering', sourceThread: ['m04@empresa.test'] }),
    chat('c04', MR, 10 * 9, T_C04),
    email('m06', MR, 10 * 10, T_M06, { subject: 'P-0005 datos del NDA' }),
    chat('c05', L, 10 * 11, T_C05),
    chat('c06', L, 10 * 12, T_C06, { sourceThread: ['chat:c05'] }),
    email('m07', D, 10 * 13, T_M07, { subject: 'Otro NDA con Acme' }),
    email('m08', S, 10 * 14, T_M08, { subject: 'NDA con Beta' }),
    chat('c07', MR, 10 * 15, T_C07),
    email('m09', L, 10 * 16, T_M09, { subject: 'Revisión del acuerdo con Delta' }),
    email('m10', L, 10 * 17, T_M10, {
      subject: 'Re: Revisión del acuerdo con Delta', sourceThread: ['m09@empresa.test'],
      attachments: [att('bbb', 'acuerdo-delta.pdf')],
    }),
    email('m11', MR, M11_MIN, T_M02, { subject: 'Contrato de limpieza otra vez' }),
    email('m12', A, M11_MIN + 60, T_M12, { subject: 'Consulta P-0001' }),
  ];
}

// As inbox.ts delivers them: chats first, then emails.
function mixed(): IncomingMessage[] {
  const b = inbox();
  return [...b.filter((m) => m.channel === 'chat').reverse(), ...b.filter((m) => m.channel === 'email').reverse()];
}

const source = (id: string) => ({ sourceId: id, reason: 'source' as const });
const dup = (id: string) => ({ sourceId: id, reason: 'duplicate' as const });
const thread = (id: string) => ({ sourceId: id, reason: 'thread' as const });
const byId = (id: string) => ({ sourceId: id, reason: 'id_in_subject' as const });

const EXPECTED: Expected = {
  requests: [
    { messages: [source('m01@empresa.test'), dup('chat:c01')], type: 'nda', status: 'received', requesters: [L], missingAtEntry: [], missing: [] },
    { messages: [source('m02@empresa.test'), dup('chat:c02'), dup('m11@empresa.test')], type: 'supplier', status: 'received', requesters: [MR, S], missingAtEntry: [], missing: [] },
    { messages: [source('m03@empresa.test'), dup('chat:c03')], type: 'document_review', status: 'received', requesters: [D], missingAtEntry: [], missing: [] },
    { messages: [source('m04@empresa.test'), thread('m05@empresa.test')], type: 'supplier', status: 'received', requesters: [A], missingAtEntry: ['service_scope', 'term'], missing: [] },
    { messages: [source('chat:c04'), byId('m06@empresa.test')], type: 'nda', status: 'received', requesters: [MR], missingAtEntry: ['counterparty', 'purpose'], missing: [] },
    { messages: [source('chat:c05'), thread('chat:c06')], type: 'nda', status: 'received', requesters: [L], missingAtEntry: ['type'], missing: [] },
    { messages: [source('m07@empresa.test')], type: 'nda', status: 'received', requesters: [D], missingAtEntry: [], missing: [] },
    { messages: [source('m08@empresa.test')], type: 'nda', status: 'received', requesters: [S], missingAtEntry: [], missing: [] },
    { messages: [source('chat:c07')], type: 'supplier', status: 'incomplete', requesters: [MR], missingAtEntry: ['term'], missing: ['term'] },
    { messages: [source('m09@empresa.test'), thread('m10@empresa.test')], type: 'document_review', status: 'received', requesters: [L], missingAtEntry: ['attached_document'], missing: [] },
    { messages: [source('m12@empresa.test')], type: 'unknown', status: 'incomplete', requesters: [A], missingAtEntry: ['type'], missing: ['type'] },
  ],
  possibleDuplicates: [{ sourceId: 'm07@empresa.test', sourceCandidate: 'm01@empresa.test' }],
  readErrors: [],
};

const request = (r: IntakeResult, id: string): Request => {
  const p = r.requests.find((x) => x.id === id);
  assert.ok(p, `missing ${id}`);
  return p;
};
const mergesBy = (r: IntakeResult, reason: string) =>
  r.merges.filter((f) => f.reason === reason).map((f) => [f.sourceId, f.requestId]);
const missingAtEntry = (r: IntakeResult, id: string): FieldName[] | undefined =>
  r.events.find((e) => e.requestId === id && e.action === 'incomplete_request')?.detail.fields;

test('CA-7: 11 requests P-0001..P-0011 in table order, and two runs give the same JSON', () => {
  const r = processInbox(mixed());
  assert.deepEqual(r.requests.map((p) => p.id), Array.from({ length: 11 }, (_, i) => `P-${String(i + 1).padStart(4, '0')}`));
  assert.deepEqual(r.requests.map((p) => p.messages[0]), [
    'm01@empresa.test', 'm02@empresa.test', 'm03@empresa.test', 'm04@empresa.test', 'chat:c04', 'chat:c05',
    'm07@empresa.test', 'm08@empresa.test', 'chat:c07', 'm09@empresa.test', 'm12@empresa.test',
  ]);
  assert.equal(JSON.stringify(processInbox(mixed())), JSON.stringify(r));
  assert.equal(JSON.stringify(processInbox(inbox())), JSON.stringify(r));
});

test('CA-9, CA-11: 6 requests with missing fields at entry and one notice per incomplete_request', () => {
  const r = processInbox(mixed());
  const expected: Record<string, FieldName[]> = {
    'P-0004': ['service_scope', 'term'], 'P-0005': ['counterparty', 'purpose'], 'P-0006': ['type'],
    'P-0009': ['term'], 'P-0010': ['attached_document'], 'P-0011': ['type'],
  };
  const incomplete = r.events.filter((e) => e.action === 'incomplete_request');
  assert.deepEqual(incomplete.map((e) => e.requestId), Object.keys(expected));
  for (const [id, fields] of Object.entries(expected)) assert.deepEqual(missingAtEntry(r, id), fields, id);
  for (const e of incomplete) assert.deepEqual(e.detail.fields, expected[e.requestId], e.requestId);
  assert.equal(request(r, 'P-0006').missing.length, 0);
});

test('CA-12, CA-13: merges by thread (m05, c06, m10) and by ID in the subject (m06)', () => {
  const r = processInbox(mixed());
  assert.deepEqual(mergesBy(r, 'thread').sort(), [
    ['chat:c06', 'P-0006'], ['m05@empresa.test', 'P-0004'], ['m10@empresa.test', 'P-0010'],
  ]);
  assert.deepEqual(mergesBy(r, 'id_in_subject'), [['m06@empresa.test', 'P-0005']]);
  assert.ok(r.merges.filter((f) => f.reason !== 'duplicate').every((f) => f.confidence === 1));
});

test('CA-16, CA-17: duplicate merges and requesters of P-0001, P-0002 and P-0003', () => {
  const r = processInbox(mixed());
  assert.deepEqual(mergesBy(r, 'duplicate').sort(), [
    ['chat:c01', 'P-0001'], ['chat:c02', 'P-0002'], ['chat:c03', 'P-0003'], ['m11@empresa.test', 'P-0002'],
  ]);
  assert.deepEqual(request(r, 'P-0002').requesters, [MR, S]);
  assert.deepEqual(request(r, 'P-0001').requesters, [L]);
  assert.deepEqual(request(r, 'P-0003').requesters, [D]);
  const added = r.events.filter((e) => e.action === 'requester_added');
  assert.ok(added.some((e) => e.requestId === 'P-0002' && e.detail.requester === S && e.detail.reason === 'duplicate'));
  assert.ok(!added.some((e) => e.requestId === 'P-0001' || e.requestId === 'P-0003'));
});

test('CA-18: m07 creates P-0007 as a possible duplicate of P-0001', () => {
  const r = processInbox(mixed());
  assert.equal(r.possibleDuplicates.length, 1);
  const p = r.possibleDuplicates[0];
  assert.equal(p?.requestId, 'P-0007');
  assert.equal(p?.candidate, 'P-0001');
  assert.equal(p?.sourceId, 'm07@empresa.test');
  assert.deepEqual(request(r, 'P-0001').messages, ['m01@empresa.test', 'chat:c01']);
});

test('m11, the same request as m02 fourteen days later, merges into P-0002: the date does not count', () => {
  const r = processInbox(mixed());
  assert.deepEqual(request(r, 'P-0002').messages, ['m02@empresa.test', 'chat:c02', 'm11@empresa.test']);
  const f = r.merges.find((x) => x.sourceId === 'm11@empresa.test');
  assert.equal(f?.reason, 'duplicate');
  assert.ok((f?.confidence ?? 0) >= MERGE_THRESHOLD);
  assert.equal(r.referrals.filter((d) => d.requestId === 'P-0002').length, 1);
});

test('CA-19: m08 and c07 create P-0008 and P-0009 with no merge or possible duplicate', () => {
  const r = processInbox(mixed());
  for (const [id, mid] of [['P-0008', 'm08@empresa.test'], ['P-0009', 'chat:c07']] as const) {
    assert.deepEqual(request(r, id).messages, [mid], id);
    assert.ok(!r.merges.some((f) => f.sourceId === mid), mid);
    assert.ok(!r.possibleDuplicates.some((d) => d.sourceId === mid), mid);
  }
});

test('CA-14b: P-0011 is unknown and P-0001 keeps only Laura', () => {
  const r = processInbox(mixed());
  assert.equal(request(r, 'P-0011').type, 'unknown');
  assert.deepEqual(request(r, 'P-0011').requesters, [A]);
  assert.deepEqual(request(r, 'P-0001').requesters, [L]);
  assert.ok(!r.merges.some((f) => f.sourceId === 'm12@empresa.test'));
});

test('CA-15: P-0006 ends as nda and received, with the counterparty from c05', () => {
  const p = request(processInbox(mixed()), 'P-0006');
  assert.equal(p.type, 'nda');
  assert.equal(p.status, 'received');
  assert.deepEqual(p.missing, []);
  assert.match(p.fields.counterparty ?? '', /Omega Datos/);
});

test('CA-20: 9 referrals with distinct requestIds and two incomplete at the end', () => {
  const r = processInbox(mixed());
  assert.equal(r.referrals.length, 9);
  assert.equal(new Set(r.referrals.map((d) => d.requestId)).size, 9);
  assert.equal(r.events.filter((e) => e.action === 'referred_to_triage').length, 9);
  assert.deepEqual(r.requests.filter((p) => p.status === 'incomplete').map((p) => p.id), ['P-0009', 'P-0011']);
  const noRefer = r.requests.map((p) => p.id).filter((id) => !r.referrals.some((d) => d.requestId === id));
  assert.deepEqual(noRefer, ['P-0009', 'P-0011']);
});

test('CA-21: valid detail keys, no undefined, and no subjects, bodies or field values', () => {
  const entry = mixed();
  const r = processInbox(entry);
  const allowed: ReadonlySet<keyof EventDetail> = new Set<keyof EventDetail>([
    'sourceId', 'channel', 'reason', 'confidence', 'fields', 'requester', 'candidate', 'type',
  ]);
  const hours = new Set(entry.map((m) => m.receivedAt));
  for (const e of r.events) {
    assert.equal(e.actor, 'intake');
    assert.ok(hours.has(e.at), `${e.action} at ${e.at}`);
    for (const [k, v] of Object.entries(e.detail)) {
      assert.ok(allowed.has(k as keyof EventDetail), `key ${k} in ${e.action}`);
      assert.notEqual(v, undefined, `${k} undefined in ${e.action}`);
    }
  }
  const output = JSON.stringify(r.events);
  const forbidden = new Set<string>();
  for (const m of entry) {
    if (m.subject !== undefined) forbidden.add(m.subject);
    for (const line of m.body.split('\n')) if (line.length > 12) forbidden.add(line);
  }
  for (const p of r.requests) for (const v of Object.values(p.fields)) forbidden.add(v);
  for (const s of forbidden) assert.ok(!output.includes(s), `leaks: ${s}`);
});

test('evaluate: duplicates and missing at entry with precision and recall 1, no request differences', () => {
  const ev = evaluate(processInbox(mixed()), [], EXPECTED);
  assert.deepEqual(ev.requests.differences, []);
  assert.equal(ev.requests.expected, 11);
  assert.equal(ev.requests.obtained, 11);
  assert.equal(ev.duplicates.precision, 1);
  assert.equal(ev.duplicates.recall, 1);
  assert.equal(ev.duplicates.vp, 4);
  assert.equal(ev.missingAtEntry.precision, 1);
  assert.equal(ev.missingAtEntry.recall, 1);
  assert.equal(ev.missingAtEntry.vp, 8);
  assert.deepEqual(ev.possibleDuplicates, { expected: 1, marked: 1, match: 1 });
});

test('CA-14a: Ana replies in the m01 thread and is added to P-0001 by thread, even with identical text', () => {
  const base = () => [
    email('m01', L, 10, T_M01, { subject: 'NDA con Acme' }),
    chat('c01', L, 20, T_C01),
  ];
  for (const body of [T_M12, T_M01]) {
    const r = processInbox([
      ...base(),
      email('r-ana', A, 30, body, { subject: 'Re: NDA Acme', sourceThread: ['m01@empresa.test'] }),
    ]);
    assert.equal(r.requests.length, 1);
    assert.deepEqual(request(r, 'P-0001').requesters, [L, A]);
    assert.deepEqual(r.merges.map((f) => [f.sourceId, f.reason]), [['chat:c01', 'duplicate'], ['r-ana@empresa.test', 'thread']]);
    assert.equal(r.merges[1]?.confidence, 1);
    assert.equal(r.possibleDuplicates.length, 0);
    const added = r.events.filter((e) => e.action === 'requester_added');
    assert.equal(added.length, 1);
    assert.deepEqual(added[0]?.detail, { requester: A, reason: 'thread', confidence: 1 });
  }
});

test('CA-14b: the P-0001 ID in Ana\'s subject does not associate by ID and, without similarity, does not add her; with duplicate text it does, as a duplicate', () => {
  const m01 = email('m01', L, 10, T_M01, { subject: 'NDA con Acme' });
  const noSimilar = processInbox([m01, email('a1', A, 20, T_M12, { subject: 'Consulta P-0001' })]);
  assert.equal(noSimilar.requests.length, 2);
  assert.deepEqual(request(noSimilar, 'P-0001').requesters, [L]);
  assert.equal(noSimilar.merges.length, 0);

  const withText = processInbox([m01, email('a2', A, 20, T_C01, { subject: 'P-0001' })]);
  assert.equal(withText.requests.length, 1);
  assert.deepEqual(withText.merges.map((f) => f.reason), ['duplicate']);
  assert.deepEqual(request(withText, 'P-0001').requesters, [L, A]);
  const added = withText.events.find((e) => e.action === 'requester_added');
  assert.equal(added?.detail.reason, 'duplicate');
  assert.equal(added?.detail.requester, A);
});
