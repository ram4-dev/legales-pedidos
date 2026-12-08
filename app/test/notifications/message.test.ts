import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_NAMES } from '../../src/contract/index.ts';
import { DATA_REQUEST, draftNotice } from '../../src/notifications/index.ts';
import type { Notification } from '../../src/notifications/index.ts';
import { classify } from '../../src/intake/classify.ts';
import { extractFields } from '../../src/intake/extract.ts';

const base = { eventId: 'intake:1', requestId: 'P-0015', to: 'laura.gomez@empresa.test', at: '2026-12-01T09:00:00.000Z' } as const;

test('aviso de faltan_datos: un mensaje que pide cada dato, en orden, y se responde en el hilo', () => {
  const n: Notification = { ...base, reason: 'missing_data', status: 'incomplete', missing: ['type'] };
  const m = draftNotice(n);
  assert.equal(m.title, 'P-0015: faltan datos');
  assert.equal(m.message, 'Para avanzar con P-0015 nos falta:\n- Qué es: NDA, contrato con proveedor o revisión de documento.\n\nRespondé este mensaje.\n\nLegales');
  assert.match(m.message, /Respondé este mensaje/);
  assert.doesNotMatch(m.message, /@|Acme/);
});

test('cada campo que puede faltar tiene su pedido de dato', () => {
  for (const c of FIELD_NAMES) assert.ok(DATA_REQUEST[c].length > 0, c);
});

test('una respuesta con las etiquetas del aviso la lee el Intake', () => {
  const response = 'Contraparte: Acme SA\nPropósito: evaluar una integración\nObjeto del servicio: limpieza de oficinas\nPlazo: 12 meses';
  assert.deepEqual(extractFields(response), {
    counterparty: 'Acme SA', purpose: 'evaluar una integración', service_scope: 'limpieza de oficinas', term: '12 meses',
  });
  for (const [text, type] of [['Es un NDA', 'nda'], ['Es un contrato con un proveedor', 'supplier'], ['Es la revisión de un documento que nos mandaron', 'document_review']] as const) {
    assert.equal(classify(text), type, text);
  }
});

test('avisos de tomado y completado', () => {
  assert.deepEqual(draftNotice({ ...base, reason: 'taken', status: 'in_template' }), {
    title: 'P-0015: en curso',
    message: 'P-0015 está en plantilla.\n\nLegales',
  });
  assert.equal(draftNotice({ ...base, reason: 'completed', status: 'completed' }).title, 'P-0015: listo');
});
