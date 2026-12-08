import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_FIELDS, missingFields } from '../../src/intake/validate.ts';
import type { Fields } from '../../src/intake/types.ts';

test('desconocido → [`tipo`]', () => {
  assert.deepEqual(missingFields('unknown', {}, 0), ['type']);
  assert.deepEqual(missingFields('unknown', { counterparty: 'Acme Logística' }, 2), ['type']);
});

test('faltantes en orden por tipo', () => {
  assert.deepEqual(missingFields('nda', {}, 0), ['counterparty', 'purpose']);
  assert.deepEqual(missingFields('nda', { purpose: 'evaluar envíos' }, 0), ['counterparty']);
  assert.deepEqual(missingFields('supplier', { term: '12 meses' }, 0), ['counterparty', 'purpose', 'service_scope']);
  assert.deepEqual(missingFields('supplier', { counterparty: 'X', purpose: 'Y', service_scope: 'Z' }, 0), ['term']);
  assert.deepEqual(missingFields('document_review', {}, 0), ['counterparty', 'purpose', 'attached_document']);
  assert.deepEqual(
    missingFields('document_review', { counterparty: 'Delta Consultores S.A.', purpose: 'revisar el acuerdo' }, 0),
    ['attached_document'],
  );
  assert.deepEqual(missingFields('nda', { counterparty: 'Acme', purpose: 'evaluate' }, 0), []);
});

test('`documento_adjunto` por cantidad (0 falta, 1 no)', () => {
  const fields: Fields = { counterparty: 'Delta Consultores S.A.', purpose: 'revisar el acuerdo' };
  assert.deepEqual(missingFields('document_review', fields, 0), ['attached_document']);
  assert.deepEqual(missingFields('document_review', fields, 1), []);
  assert.deepEqual(missingFields('document_review', fields, 3), []);
});

test('valor en blanco cuenta como faltante', () => {
  assert.deepEqual(missingFields('nda', { counterparty: '   ', purpose: '' }, 0), ['counterparty', 'purpose']);
});

test('devuelve un array nuevo y no modifica `campos`', () => {
  const fields: Fields = { counterparty: 'Acme' };
  const copy = { ...fields };
  const a = missingFields('nda', fields, 0);
  a.push('type');
  assert.deepEqual(fields, copy);
  assert.deepEqual(missingFields('nda', fields, 0), ['purpose']);
  assert.deepEqual(MIN_FIELDS.nda, ['counterparty', 'purpose']);
});
