import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEÑALES, clasificar } from '../../src/intake/clasificar.ts';

test('reconoce nda, proveedor y revisión', () => {
  assert.equal(clasificar('Necesitamos un NDA con Acme Logística'), 'nda');
  assert.equal(clasificar('Acuerdo de confidencialidad con Beta'), 'nda');
  assert.equal(clasificar('Contrato de servicio con Limpiezas Sur S.R.L.'), 'proveedor');
  assert.equal(clasificar('Contrato de suministro con Omega Datos S.A.'), 'proveedor');
  assert.equal(clasificar('Necesito un contrato con el proveedor Gamma Software'), 'proveedor');
  assert.equal(clasificar('Revisar el contrato que nos mandó Delta Consultores S.A.'), 'revision_documento');
  assert.equal(clasificar('Nos enviaron un acuerdo, por favor revisen'), 'revision_documento');
});

test('mayúsculas y acentos no cambian el tipo', () => {
  assert.equal(clasificar('NECESITAMOS UN NDA'), 'nda');
  assert.equal(clasificar('necesitamos un nda'), 'nda');
  assert.equal(clasificar('CONFIDENCIALIDAD'), 'nda');
  assert.equal(clasificar('REVISIÓN del contrato'), 'revision_documento');
  assert.equal(clasificar('Nos mandó un borrador'), 'revision_documento');
  assert.equal(clasificar('NOS MANDÓ UN BORRADOR'), 'revision_documento');
});

test('más señales de un tipo que de otro gana', () => {
  assert.equal(
    clasificar('Revisar el contrato de servicio con el proveedor Gamma'),
    'proveedor',
  );
});

test('sin señales → desconocido', () => {
  assert.equal(clasificar('Tengo que firmar algo'), 'desconocido');
  assert.equal(clasificar(''), 'desconocido');
});

test('empate → desconocido', () => {
  assert.equal(clasificar('Un NDA con el proveedor Acme'), 'desconocido');
});

test('las señales no usan flags g ni y', () => {
  for (const señales of Object.values(SEÑALES)) {
    for (const señal of señales) assert.doesNotMatch(señal.flags, /[gy]/);
  }
});
