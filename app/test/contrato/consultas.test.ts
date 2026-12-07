import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lecturaHechosPermisos } from '../../src/contrato/index.ts';

const EN = '2026-12-01T09:00:00.000Z';
const LISTADO = { id: 'permisos:1', origen: 'permisos', en: EN, usuario: 'carla', accion: 'listado', cantidad: 3 };
const ACCESO = { id: 'permisos:2', origen: 'permisos', en: EN, pedidoId: 'P-0004', usuario: null, accion: 'acceso_denegado' };
const lectura = (...hechos: readonly unknown[]): unknown => ({ clase: 'ok', hechos, cursor: 'permisos:2' });

test('CA-U10: lecturaHechosPermisos acepta listado con seis claves exactas y rechaza listado con pedidoId, sin cantidad o con cantidad inválida, y acceso con cantidad', () => {
  const ok = lectura(LISTADO, ACCESO, { ...LISTADO, id: 'permisos:3', usuario: null, cantidad: 0 });
  assert.deepEqual(lecturaHechosPermisos(ok), ok);
  const rechazados: readonly (readonly [string, unknown])[] = [
    ['listado con pedidoId', { ...LISTADO, pedidoId: 'P-0004' }],
    ['listado sin cantidad y con pedidoId', { id: LISTADO.id, origen: 'permisos', en: EN, usuario: 'carla', accion: 'listado', pedidoId: 'P-0004' }],
    ['listado sin cantidad', { id: LISTADO.id, origen: 'permisos', en: EN, usuario: 'carla', accion: 'listado' }],
    ['cantidad negativa', { ...LISTADO, cantidad: -1 }],
    ['cantidad decimal', { ...LISTADO, cantidad: 1.5 }],
    ['cantidad de texto', { ...LISTADO, cantidad: '3' }],
    ['cantidad no segura', { ...LISTADO, cantidad: Number.MAX_SAFE_INTEGER + 1 }],
    ['séptima clave', { ...LISTADO, cuerpo: 'TRAMPA' }],
    ['acceso con cantidad', { ...ACCESO, cantidad: 1 }],
    ['acceso con cantidad en lugar de pedidoId', { id: ACCESO.id, origen: 'permisos', en: EN, usuario: null, accion: 'acceso_denegado', cantidad: 1 }],
    ['acceso sin pedidoId', { id: ACCESO.id, origen: 'permisos', en: EN, usuario: null, accion: 'acceso_denegado', extra: 1 }],
    ['listado con usuario numérico', { ...LISTADO, usuario: 4 }],
  ];
  for (const [d, h] of rechazados) assert.equal(lecturaHechosPermisos(lectura(LISTADO, h)), undefined, d);
});
