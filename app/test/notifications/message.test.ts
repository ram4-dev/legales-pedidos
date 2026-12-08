import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_NAMES } from '../../src/contract/index.ts';
import { DATA_REQUEST, draftNotice } from '../../src/notifications/index.ts';
import type { Notification } from '../../src/notifications/index.ts';
import { classify } from '../../src/intake/classify.ts';
import { extractFields } from '../../src/intake/extract.ts';

const base = { eventId: 'intake:1', requestId: 'P-0015', to: 'laura.gomez@empresa.test', at: '2026-12-01T09:00:00.000Z' } as const;

test('missing_data notice: one message that asks for each field, in order, and is answered in the thread', () => {
  const n: Notification = { ...base, reason: 'missing_data', status: 'incomplete', missing: ['type'] };
  const m = draftNotice(n);
  assert.equal(m.title, 'P-0015: missing data');
  assert.equal(m.message, 'To move forward with P-0015 we need:\n- Type: NDA, contrato con proveedor or revisión de documento.\n\nReply to this message.\n\nLegal');
  assert.match(m.message, /Reply to this message/);
  assert.doesNotMatch(m.message, /@|Acme/);
});

test('every field that can be missing has its data request', () => {
  for (const c of FIELD_NAMES) assert.ok(DATA_REQUEST[c].length > 0, c);
});

test('the Intake reads a reply that uses the notice labels', () => {
  const response = 'Contraparte: Acme SA\nPropósito: evaluar una integración\nObjeto del servicio: limpieza de oficinas\nPlazo: 12 meses';
  assert.deepEqual(extractFields(response), {
    counterparty: 'Acme SA', purpose: 'evaluar una integración', service_scope: 'limpieza de oficinas', term: '12 meses',
  });
  for (const [text, type] of [['Es un NDA', 'nda'], ['Es un contrato con un proveedor', 'supplier'], ['Es la revisión de un documento que nos mandaron', 'document_review']] as const) {
    assert.equal(classify(text), type, text);
  }
});

test('taken and completed notices', () => {
  assert.deepEqual(draftNotice({ ...base, reason: 'taken', status: 'in_template' }), {
    title: 'P-0015: in progress',
    message: 'P-0015 is in template.\n\nLegal',
  });
  assert.equal(draftNotice({ ...base, reason: 'completed', status: 'completed' }).title, 'P-0015: done');
});
