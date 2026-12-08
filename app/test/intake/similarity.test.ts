import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message, similarOf } from './helpers.ts';
import type { RequestView } from './helpers.ts';
import type { IncomingMessage } from '../../src/intake/types.ts';
import {
  COUNTERPARTY_WEIGHT, MERGE_THRESHOLD, REVIEW_THRESHOLD, candidateOf, duplicateConfidence, confidenceBound, jaccard,
} from '../../src/intake/similarity.ts';
import type { Candidate } from '../../src/intake/similarity.ts';

// La confianza contra un pedido armado a mano, con el mismo Jaccard y adjunto que devuelve la base.
const confidence = (c: Candidate, v: RequestView): number => {
  const x = similarOf(c, v);
  return duplicateConfidence(c, v.counterparty === undefined ? { type: v.type } : { type: v.type, counterparty: v.counterparty }, x.jaccard, x.attachment);
};

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test';
const at = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const view = (p: Partial<RequestView> & { id: string; messages: IncomingMessage[] }): RequestView =>
  ({ type: 'nda', requesters: [L], hashes: new Set(), ...p });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_C02 = 'Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses';
const T_M03 = 'Revisar el contrato que nos mandó Gamma Software S.A. por licencias';
const T_C03 = 'Les paso de nuevo el contrato de Gamma Software S.A. para revisar';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';
const T_M08 = 'NDA con Beta Transportes S.A. para evaluar la integración del sistema de envíos';
const T_C07 = 'Contrato de servicio con Acme Logística, objeto transporte de muestras, para abastecer el laboratorio';
const T_C05 = 'Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?';
const att = { name: 'a.pdf', mimeType: 'application/pdf', sha256: 'aaa', bytes: 1 };

const m01 = message({ sourceId: 'm01@empresa.test', receivedAt: at(0), body: T_M01 });
const viewM01 = view({ id: 'P-0001', messages: [m01], counterparty: 'Acme Logística S.A.' });
const viewM02 = view({
  id: 'P-0002', type: 'supplier', requesters: [MR], counterparty: 'Limpiezas Sur S.R.L.',
  messages: [message({ sourceId: 'm02@empresa.test', receivedAt: at(0), body: T_M02 })],
});

test('jaccard: iguales, disjuntos, vacíos y parcial', () => {
  assert.equal(jaccard(new Set(['a', 'b']), new Set(['a', 'b'])), 1);
  assert.equal(jaccard(new Set(['a']), new Set(['b'])), 0);
  assert.equal(jaccard(new Set(), new Set()), 0);
  assert.equal(jaccard(new Set(['a', 'b']), new Set(['b', 'c'])), 1 / 3);
});

test('candidatoDe extrae tipo, contraparte, palabras y hashes', () => {
  const c = candidateOf(m01);
  assert.equal(c.type, 'nda');
  assert.equal(c.counterparty, 'Acme Logística S.A.');
  assert.ok(c.words.has('acme') && c.words.has('logistica'));
  assert.equal(c.hashes.size, 0);
  const without = candidateOf(message({ body: 'hola', attachments: [att] }));
  assert.equal('counterparty' in without, false);
  assert.deepEqual([...without.hashes], ['aaa']);
});

test('CA-16: chat que repite el correo del mismo NDA supera el umbral de fusión', () => {
  const c = candidateOf(message({ channel: 'chat', receivedAt: at(60), body: T_C01 }));
  assert.ok(confidence(c, viewM01) >= MERGE_THRESHOLD);
});

test('CA-17: contrato de servicio repetido por otra persona supera el umbral de fusión', () => {
  const c = candidateOf(message({ sender: 'sofia.paz@empresa.test', receivedAt: at(60), body: T_C02 }));
  assert.ok(confidence(c, viewM02) >= MERGE_THRESHOLD);
});

test('CA-16: mismo PDF y misma contraparte supera el umbral de fusión', () => {
  const m03 = message({ sourceId: 'm03@empresa.test', receivedAt: at(0), body: T_M03, attachments: [att] });
  const p = view({
    id: 'P-0003', type: 'document_review', counterparty: 'Gamma Software S.A.',
    messages: [m03], hashes: new Set(['aaa']),
  });
  const c = candidateOf(message({ receivedAt: at(60), body: T_C03, attachments: [att] }));
  assert.ok(confidence(c, p) >= MERGE_THRESHOLD);
});

test('CA-18: misma contraparte con otro propósito cae en la zona gris', () => {
  const v = confidence(candidateOf(message({ receivedAt: at(60), body: T_M07 })), viewM01);
  assert.ok(v >= REVIEW_THRESHOLD && v < MERGE_THRESHOLD, `valor ${v}`);
});

test('CA-19: otra contraparte u otro tipo dan 0', () => {
  assert.equal(confidence(candidateOf(message({ receivedAt: at(60), body: T_M08 })), viewM01), 0);
  assert.equal(confidence(candidateOf(message({ receivedAt: at(60), body: T_C07 })), viewM01), 0);
});

test('la fecha no importa: el mismo pedido diez días o un año antes o después da la misma confianza', () => {
  const base = Date.parse(at(0));
  const a = (ms: number) => candidateOf(message({ receivedAt: new Date(base + ms).toISOString(), body: T_M02 }));
  const near = confidence(a(60_000), viewM02);
  assert.ok(near >= MERGE_THRESHOLD);
  for (const ms of [10 * 86_400_000, 365 * 86_400_000, -365 * 86_400_000]) assert.equal(confidence(a(ms), viewM02), near);
});

test('sin palabras ni adjunto en común no se llega a la revisión: la base puede descartar esos pedidos', () => {
  assert.ok(COUNTERPARTY_WEIGHT < REVIEW_THRESHOLD);
  assert.ok(confidenceBound(0, false) < REVIEW_THRESHOLD);
});

test('cotaConfianza nunca es menor que la confianza real', () => {
  for (const [c, v] of [[candidateOf(message({ body: T_C01 })), viewM01], [candidateOf(message({ body: T_M07 })), viewM01], [candidateOf(message({ body: T_C02 })), viewM02]] as const) {
    const x = similarOf(c, v);
    assert.ok(confidenceBound(x.jaccard, x.attachment) >= confidence(c, v));
  }
});

test('CA-19: el tipo desconocido no veta', () => {
  const c = candidateOf(message({ receivedAt: at(60), body: T_C05 }));
  assert.equal(c.type, 'unknown');
  const p = view({
    id: 'P-0001', counterparty: 'Omega Datos S.A.',
    messages: [message({ receivedAt: at(0), body: 'NDA con Omega Datos S.A. para evaluar la plataforma' })],
  });
  assert.ok(confidence(c, p) > 0);
});

test('el resultado tiene 3 decimales como máximo y no modifica la vista', () => {
  const m = message({ receivedAt: at(0), body: T_M01 });
  const p = view({ id: 'P-0001', counterparty: 'Acme Logística S.A.', messages: [m], hashes: new Set() });
  Object.freeze(m); Object.freeze(p.messages); Object.freeze(p.requesters); Object.freeze(p);
  const v = confidence(candidateOf(message({ receivedAt: at(60), body: T_C01 })), p);
  assert.equal(Math.round(v * 1000) / 1000, v);
  assert.ok(Math.abs(v - 0.633) < 0.002, `valor ${v}`);
});
