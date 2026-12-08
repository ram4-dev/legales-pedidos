import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNALS, classify } from '../../src/intake/classify.ts';

test('reconoce nda, proveedor y revisión', () => {
  assert.equal(classify('Necesitamos un NDA con Acme Logística'), 'nda');
  assert.equal(classify('Acuerdo de confidencialidad con Beta'), 'nda');
  assert.equal(classify('Contrato de servicio con Limpiezas Sur S.R.L.'), 'supplier');
  assert.equal(classify('Contrato de suministro con Omega Datos S.A.'), 'supplier');
  assert.equal(classify('Necesito un contrato con el proveedor Gamma Software'), 'supplier');
  assert.equal(classify('Revisar el contrato que nos mandó Delta Consultores S.A.'), 'document_review');
  assert.equal(classify('Nos enviaron un acuerdo, por favor revisen'), 'document_review');
});

test('mayúsculas y acentos no cambian el tipo', () => {
  assert.equal(classify('NECESITAMOS UN NDA'), 'nda');
  assert.equal(classify('necesitamos un nda'), 'nda');
  assert.equal(classify('CONFIDENCIALIDAD'), 'nda');
  assert.equal(classify('REVISIÓN del contrato'), 'document_review');
  assert.equal(classify('Nos mandó un borrador'), 'document_review');
  assert.equal(classify('NOS MANDÓ UN BORRADOR'), 'document_review');
});

test('más señales de un tipo que de otro gana', () => {
  assert.equal(
    classify('Revisar el contrato de servicio con el proveedor Gamma'),
    'supplier',
  );
});

test('sin señales → desconocido', () => {
  assert.equal(classify('Tengo que firmar algo'), 'unknown');
  assert.equal(classify(''), 'unknown');
});

test('empate → desconocido', () => {
  assert.equal(classify('Un NDA con el proveedor Acme'), 'unknown');
});

test('las señales no usan flags g ni y', () => {
  for (const signals of Object.values(SIGNALS)) {
    for (const signal of signals) assert.doesNotMatch(signal.flags, /[gy]/);
  }
});
