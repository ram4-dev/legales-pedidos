import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REQUEST_TYPES, cursor } from '../../src/contract/index.ts';
import type { IntakeEvent, Track, KnownType } from '../../src/contract/index.ts';
import { CRITERIA_BY_TYPE, triageCommands, trackFor } from '../../src/triage/triage.ts';
import type { YesNo } from '../../src/triage/triage.ts';

const YES_NO: readonly YesNo[] = ['yes', 'no'];

test('CA-T1: rutaPara da la ruta esperada en las 8 combinaciones de criterios', () => {
  let views = 0;
  for (const approvedTemplate of YES_NO) for (const counterpartyChanges of YES_NO) for (const specializedReview of YES_NO) {
    const expected: Track = specializedReview === 'yes'
      ? 'specialized_review'
      : approvedTemplate === 'yes' && counterpartyChanges === 'no' ? 'template' : 'drafting';
    assert.equal(trackFor({ approvedTemplate, counterpartyChanges, specializedReview }), expected,
      `${approvedTemplate}/${counterpartyChanges}/${specializedReview}`);
    views += 1;
  }
  assert.equal(views, 8);
});

test('CA-T2: CRITERIOS_POR_TIPO manda nda a plantilla, proveedor a redaccion y revision_documento a revision_especializada', () => {
  assert.equal(trackFor(CRITERIA_BY_TYPE.nda), 'template');
  assert.equal(trackFor(CRITERIA_BY_TYPE.supplier), 'drafting');
  assert.equal(trackFor(CRITERIA_BY_TYPE.document_review), 'specialized_review');
});

test('CA-T2: la tabla cubre todos los tipos conocidos y dice que es un supuesto a validar con Legales', () => {
  const known = REQUEST_TYPES.filter((t) => t !== 'unknown').sort();
  assert.deepEqual(Object.keys(CRITERIA_BY_TYPE).sort(), known);
  const source = readFileSync(new URL('../../src/triage/triage.ts', import.meta.url), 'utf8');
  assert.match(source, /validar con Legales/);
});

const referredOf = (type: KnownType): IntakeEvent => ({
  id: cursor('intake', 7), source: 'intake', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001', action: 'referred_to_triage', type,
});

test('CA-T3: derivado_a_triage da ingresar y asignar_ruta con requestIds deterministas', () => {
  const h = referredOf('nda');
  assert.deepEqual(triageCommands(h), [
    { type: 'enter', commandId: 'intake:7', requestId: 'P-0001', requestType: 'nda' },
    { type: 'assign_track', commandId: 'triage:intake:7', requestId: 'P-0001', track: 'template' },
  ]);
  assert.deepEqual(triageCommands(h), triageCommands(referredOf('nda')));
  assert.equal(triageCommands(referredOf('document_review'))[1]?.type, 'assign_track');
  assert.deepEqual(triageCommands(referredOf('supplier')).map((c) => c.type === 'assign_track' ? c.track : null), [null, 'drafting']);
});

test('CA-T3: las demás acciones del Intake no dan comandos y el hecho no se modifica', () => {
  const base = { id: cursor('intake', 1), source: 'intake', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001' } as const;
  const events: readonly IntakeEvent[] = [
    { ...base, action: 'request_created', channel: 'email', type: 'nda', requester: 'laura.gomez@empresa.test' },
    { ...base, action: 'message_associated', channel: 'email', requester: 'laura.gomez@empresa.test', reason: 'thread', confidence: 1 },
    { ...base, action: 'requester_added', requester: 'pablo.medina@empresa.test', reason: 'thread', confidence: 1 },
    { ...base, action: 'incomplete_request', missing: ['term'] },
    { ...base, action: 'data_completed', reason: 'thread', completed: ['term'] },
    { ...base, action: 'possible_duplicate', candidate: 'P-0002', confidence: 0.5 },
  ];
  for (const h of events) {
    const before = structuredClone(h);
    assert.deepEqual(triageCommands(h), [], h.action);
    assert.deepEqual(h, before);
  }
  const d = referredOf('nda');
  const before = structuredClone(d);
  triageCommands(d);
  assert.deepEqual(d, before);
});
