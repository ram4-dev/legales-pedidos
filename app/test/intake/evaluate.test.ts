import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, metric } from '../../src/intake/evaluate.ts';
import type { ReadError, AuditEvent, Expected, Request, IntakeResult } from '../../src/intake/types.ts';

function request(p: Partial<Request> = {}): Request {
  return {
    id: 'P-0001', type: 'nda', requesters: ['laura.gomez@empresa.test'], status: 'received',
    fields: {}, missing: [], messages: ['m01@empresa.test'], attachments: [], ...p,
  };
}
function result(p: Partial<IntakeResult> = {}): IntakeResult {
  return { requests: [], merges: [], possibleDuplicates: [], referrals: [], events: [], ...p };
}
function expected(p: Partial<Expected> = {}): Expected {
  return { requests: [], possibleDuplicates: [], readErrors: [], ...p };
}
function expectedRequest(source: string, p: Partial<Expected['requests'][number]> = {}): Expected['requests'][number] {
  return {
    messages: [{ sourceId: source, reason: 'source' }], type: 'nda', status: 'received',
    requesters: ['laura.gomez@empresa.test'], missingAtEntry: [], missing: [], ...p,
  };
}
function incomplete(requestId: string, fields: NonNullable<AuditEvent['detail']['fields']>): AuditEvent {
  return { at: '2026-11-16T13:00:00.000Z', actor: 'intake', requestId, action: 'incomplete_request', detail: { fields } };
}
const mergeOf = (requestId: string, sourceId: string, reason: 'thread' | 'id_in_subject' | 'duplicate') =>
  ({ requestId, sourceId, reason, confidence: 0.9 });

// Un duplicado esperado: m02 duplica a m01.
const expectedDup = () => expected({
  requests: [expectedRequest('m01@empresa.test', {
    messages: [{ sourceId: 'm01@empresa.test', reason: 'source' }, { sourceId: 'm02@empresa.test', reason: 'duplicate' }],
  })],
});

test('duplicado esperado y obtenido es un VP, sin depender del id', () => {
  const r = result({ requests: [request({ id: 'P-0042' })], merges: [mergeOf('P-0042', 'm02@empresa.test', 'duplicate')] });
  assert.equal(evaluate(r, [], expectedDup()).duplicates.vp, 1);
});

test('VP + FP + FN dan precision 0.5 y recall 0.5', () => {
  const e = expected({
    requests: [expectedRequest('m01@empresa.test', {
      messages: [
        { sourceId: 'm01@empresa.test', reason: 'source' },
        { sourceId: 'm02@empresa.test', reason: 'duplicate' },
        { sourceId: 'm03@empresa.test', reason: 'duplicate' },
      ],
    })],
  });
  const r = result({
    requests: [request()],
    merges: [mergeOf('P-0001', 'm02@empresa.test', 'duplicate'), mergeOf('P-0001', 'm09@empresa.test', 'duplicate')],
  });
  assert.deepEqual(evaluate(r, [], e).duplicates, { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
});

test('sin fusiones ni esperados: 1 y 1 (y variantes solo FP / solo FN)', () => {
  const empty = evaluate(result({ requests: [request()] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.deepEqual(empty.duplicates, { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
  const onlyFp = evaluate(
    result({ requests: [request()], merges: [mergeOf('P-0001', 'm02@empresa.test', 'duplicate')] }),
    [], expected({ requests: [expectedRequest('m01@empresa.test')] }),
  );
  assert.equal(onlyFp.duplicates.precision, 0);
  assert.equal(onlyFp.duplicates.recall, 1);
  const onlyFn = evaluate(result({ requests: [request()] }), [], expectedDup());
  assert.equal(onlyFn.duplicates.precision, 1);
  assert.equal(onlyFn.duplicates.recall, 0);
});

test('fusiones por hilo o id_en_asunto no cuentan como duplicados', () => {
  const r = result({
    requests: [request()],
    merges: [mergeOf('P-0001', 'm02@empresa.test', 'thread'), mergeOf('P-0001', 'm03@empresa.test', 'id_in_subject')],
  });
  const e = expected({
    requests: [expectedRequest('m01@empresa.test', {
      messages: [
        { sourceId: 'm01@empresa.test', reason: 'source' },
        { sourceId: 'm02@empresa.test', reason: 'thread' },
        { sourceId: 'm03@empresa.test', reason: 'id_in_subject' },
      ],
    })],
  });
  assert.deepEqual(evaluate(r, [], e).duplicates, { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
});

test('empareja por mensaje de origen aunque el id difiera', () => {
  const ev = evaluate(result({ requests: [request({ id: 'P-0009' })] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.deepEqual(ev.requests.differences, []);
});

test('faltantes al ingresar salen del primer pedido_incompleto', () => {
  const r = result({
    requests: [request({ status: 'incomplete', missing: ['term'] })],
    events: [incomplete('P-0001', ['term', 'counterparty']), incomplete('P-0001', ['term'])],
  });
  const e = expected({ requests: [expectedRequest('m01@empresa.test', { status: 'incomplete', missing: ['term'], missingAtEntry: ['term', 'purpose'] })] });
  assert.deepEqual(evaluate(r, [], e).missingAtEntry, { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
});

test('pedido sin pedido_incompleto aporta 0 pares', () => {
  const without = evaluate(result({ requests: [request()] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.deepEqual(without.missingAtEntry, { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
  const fn = evaluate(result({ requests: [request()] }), [], expected({ requests: [expectedRequest('m01@empresa.test', { missingAtEntry: ['term'] })] }));
  assert.equal(fn.missingAtEntry.fn, 1);
  assert.equal(fn.missingAtEntry.recall, 0);
});

test('pedido sobrante con pedido_incompleto suma FP de faltantes', () => {
  const r = result({ requests: [request({ messages: ['m77@empresa.test'] })], events: [incomplete('P-0001', ['term'])] });
  const ev = evaluate(r, [], expected());
  assert.equal(ev.missingAtEntry.fp, 1);
  assert.equal(ev.missingAtEntry.precision, 0);
});

test('falta pedido y pedido sobrante', () => {
  const ev = evaluate(result({ requests: [request({ messages: ['m77@empresa.test'] })] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.equal(ev.requests.expected, 1);
  assert.equal(ev.requests.obtained, 1);
  assert.deepEqual(ev.requests.differences, [
    { source: 'm01@empresa.test', problem: 'falta pedido' },
    { source: 'm77@empresa.test', requestId: 'P-0001', problem: 'pedido sobrante' },
  ]);
  assert.ok(!('requestId' in ev.requests.differences[0]!));
});

test('diferencia de tipo con el texto exacto', () => {
  const ev = evaluate(result({ requests: [request({ type: 'unknown' })] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.deepEqual(ev.requests.differences, [
    { source: 'm01@empresa.test', requestId: 'P-0001', problem: 'type: expected nda, got unknown' },
  ]);
});

test('diferencias de estado, solicitantes (orden) y faltantes (conjunto)', () => {
  const a = 'a@empresa.test';
  const b = 'b@empresa.test';
  const diff = (p: Partial<Request>, q: Partial<Expected['requests'][number]>) =>
    evaluate(result({ requests: [request(p)] }), [], expected({ requests: [expectedRequest('m01@empresa.test', q)] })).requests.differences.map((d) => d.problem);
  assert.deepEqual(diff({ status: 'incomplete' }, {}), ['status: expected received, got incomplete']);
  assert.deepEqual(diff({ requesters: [b, a] }, { requesters: [a, b] }), [`requesters: expected [${a}, ${b}], got [${b}, ${a}]`]);
  assert.deepEqual(diff({ requesters: [a] }, { requesters: [b] }), [`requesters: expected [${b}], got [${a}]`]);
  assert.deepEqual(diff({ missing: [] }, { missing: ['term', 'counterparty'] }), ['missing: expected [term, counterparty], got []']);
  assert.deepEqual(diff({ missing: ['counterparty', 'term'] }, { missing: ['term', 'counterparty'] }), []);
});

test('varias diferencias en orden; sin diferencias → []', () => {
  const ev = evaluate(result({ requests: [request({ type: 'supplier', status: 'incomplete' })] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.deepEqual(ev.requests.differences.map((d) => d.problem), [
    'type: expected nda, got supplier',
    'status: expected received, got incomplete',
  ]);
  const ok = evaluate(result({ requests: [request()] }), [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.deepEqual(ok.requests.differences, []);
});

test('posibles duplicados: candidato resuelto por id de pedido; inexistente no lanza', () => {
  const e = expected({ possibleDuplicates: [{ sourceId: 'm05@empresa.test', sourceCandidate: 'm01@empresa.test' }] });
  const pd = (candidate: string) => result({
    requests: [request()],
    possibleDuplicates: [{ requestId: 'P-0002', candidate, sourceId: 'm05@empresa.test', confidence: 0.7 }],
  });
  assert.deepEqual(evaluate(pd('P-0001'), [], e).possibleDuplicates, { expected: 1, marked: 1, match: 1 });
  assert.deepEqual(evaluate(pd('P-0099'), [], e).possibleDuplicates, { expected: 1, marked: 1, match: 0 });
  const different = result({
    requests: [request(), request({ id: 'P-0002', messages: ['m02@empresa.test'] })],
    possibleDuplicates: [{ requestId: 'P-0003', candidate: 'P-0002', sourceId: 'm05@empresa.test', confidence: 0.7 }],
  });
  assert.deepEqual(evaluate(different, [], e).possibleDuplicates, { expected: 1, marked: 1, match: 0 });
});

test('D5: fusión duplicado con pedidoId inexistente no lanza y cuenta FP', () => {
  const r = result({ requests: [request()], merges: [mergeOf('P-0404', 'm02@empresa.test', 'duplicate')] });
  const ev = evaluate(r, [], expected({ requests: [expectedRequest('m01@empresa.test')] }));
  assert.equal(ev.duplicates.fp, 1);
});

test('errores de lectura coinciden por archivo y motivo', () => {
  const expectedErrors: ReadError[] = [{ file: 'email/m01.eml', reason: 'no_date' }, { file: 'email/m02.eml', reason: 'no_sender' }];
  const obtainedErrors: ReadError[] = [{ file: 'email/m01.eml', reason: 'no_date' }, { file: 'email/m02.eml', reason: 'invalid_eml' }];
  assert.deepEqual(evaluate(result(), obtainedErrors, expected({ readErrors: expectedErrors })).readErrors, { expected: 2, obtained: 2, match: 1 });
});

test('la evaluación no contiene contenido', () => {
  const r = result({
    requests: [request({
      type: 'supplier',
      fields: { counterparty: 'SECRET-FIELD', purpose: 'SECRET-PURPOSE', term: 'SECRET-TERM' },
      attachments: [{ name: 'SECRET-ATTACHMENT.pdf', mimeType: 'application/pdf', sha256: 'h', bytes: 1 }],
    })],
  });
  const ev = JSON.stringify(evaluate(r, [], expected({ requests: [expectedRequest('m01@empresa.test')] })));
  assert.ok(!ev.includes('SECRET'));
});

test('metrica: denominadores 0 y valores', () => {
  assert.deepEqual(metric(0, 0, 0), { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
  assert.deepEqual(metric(1, 1, 1), { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
  const m = metric(0, 2, 0);
  assert.equal(m.precision, 0);
  assert.equal(m.recall, 1);
});

test('entradas vacías', () => {
  const ev = evaluate(result(), [], expected());
  assert.deepEqual(ev, {
    duplicates: metric(0, 0, 0),
    possibleDuplicates: { expected: 0, marked: 0, match: 0 },
    missingAtEntry: metric(0, 0, 0),
    requests: { expected: 0, obtained: 0, differences: [] },
    readErrors: { expected: 0, obtained: 0, match: 0 },
  });
});

test('no muta los argumentos', () => {
  const r = result({ requests: [request({ type: 'supplier' })], merges: [mergeOf('P-0001', 'm02@empresa.test', 'duplicate')], events: [incomplete('P-0001', ['term'])] });
  const errs: ReadError[] = [{ file: 'email/m01.eml', reason: 'no_date' }];
  const e = expectedDup();
  const copies = [structuredClone(r), structuredClone(errs), structuredClone(e)];
  evaluate(r, errs, e);
  assert.deepEqual([r, errs, e], copies);
});
