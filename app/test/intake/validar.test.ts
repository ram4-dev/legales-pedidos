import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS_MINIMOS, camposFaltantes } from '../../src/intake/validar.ts';
import type { Campos } from '../../src/intake/tipos.ts';

test('desconocido → [`tipo`]', () => {
  assert.deepEqual(camposFaltantes('desconocido', {}, 0), ['tipo']);
  assert.deepEqual(camposFaltantes('desconocido', { contraparte: 'Acme Logística' }, 2), ['tipo']);
});

test('faltantes en orden por tipo', () => {
  assert.deepEqual(camposFaltantes('nda', {}, 0), ['contraparte', 'proposito']);
  assert.deepEqual(camposFaltantes('nda', { proposito: 'evaluar envíos' }, 0), ['contraparte']);
  assert.deepEqual(camposFaltantes('proveedor', { plazo: '12 meses' }, 0), ['contraparte', 'proposito', 'objeto_servicio']);
  assert.deepEqual(camposFaltantes('proveedor', { contraparte: 'X', proposito: 'Y', objeto_servicio: 'Z' }, 0), ['plazo']);
  assert.deepEqual(camposFaltantes('revision_documento', {}, 0), ['contraparte', 'proposito', 'documento_adjunto']);
  assert.deepEqual(
    camposFaltantes('revision_documento', { contraparte: 'Delta Consultores S.A.', proposito: 'revisar el acuerdo' }, 0),
    ['documento_adjunto'],
  );
  assert.deepEqual(camposFaltantes('nda', { contraparte: 'Acme', proposito: 'evaluar' }, 0), []);
});

test('`documento_adjunto` por cantidad (0 falta, 1 no)', () => {
  const campos: Campos = { contraparte: 'Delta Consultores S.A.', proposito: 'revisar el acuerdo' };
  assert.deepEqual(camposFaltantes('revision_documento', campos, 0), ['documento_adjunto']);
  assert.deepEqual(camposFaltantes('revision_documento', campos, 1), []);
  assert.deepEqual(camposFaltantes('revision_documento', campos, 3), []);
});

test('valor en blanco cuenta como faltante', () => {
  assert.deepEqual(camposFaltantes('nda', { contraparte: '   ', proposito: '' }, 0), ['contraparte', 'proposito']);
});

test('devuelve un array nuevo y no modifica `campos`', () => {
  const campos: Campos = { contraparte: 'Acme' };
  const copia = { ...campos };
  const a = camposFaltantes('nda', campos, 0);
  a.push('tipo');
  assert.deepEqual(campos, copia);
  assert.deepEqual(camposFaltantes('nda', campos, 0), ['proposito']);
  assert.deepEqual(CAMPOS_MINIMOS.nda, ['contraparte', 'proposito']);
});
