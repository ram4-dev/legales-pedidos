import test from 'node:test';
import assert from 'node:assert/strict';
import { RegistroAccesos } from '../src/registro.ts';
import type { FuenteHechos, HechoPermisos } from '../../app/src/contrato/index.ts';

const RELOJ = '2026-12-06T12:00:00.000Z';
const nuevo = (): RegistroAccesos => new RegistroAccesos(() => RELOJ);
const acceso = { pedidoId: 'P-0003', usuario: 'ana', accion: 'acceso_permitido' } as const;

test('CA-P18: con el registro vacío, leerDesde(null) devuelve ok sin hechos y cursor null', async () => {
  assert.deepEqual(await nuevo().leerDesde(null), { clase: 'ok', hechos: [], cursor: null });
});

test('CA-P18: registrar pone id permisos:<n> contiguo, origen permisos y en del reloj, y congela el hecho', async () => {
  const r = nuevo();
  const a = await r.registrar(acceso);
  const b = await r.registrar({ pedidoId: 'P-9999', usuario: null, accion: 'acceso_denegado' });
  assert.deepEqual(a, { id: 'permisos:1', origen: 'permisos', en: RELOJ, pedidoId: 'P-0003', usuario: 'ana', accion: 'acceso_permitido' });
  assert.equal(b.id, 'permisos:2');
  assert.equal(b.usuario, null);
  assert.ok(Object.isFrozen(a) && Object.isFrozen(b));
});

test('CA-P18: leer desde el último cursor devuelve solo lo nuevo y sin novedades devuelve el mismo cursor', async () => {
  const r = nuevo();
  await r.registrar(acceso);
  const primera = await r.leerDesde(null);
  assert.equal(primera.clase, 'ok');
  if (primera.clase !== 'ok') return;
  assert.equal(primera.cursor, 'permisos:1');
  assert.deepEqual(await r.leerDesde('permisos:1'), { clase: 'ok', hechos: [], cursor: 'permisos:1' });
  await r.registrar(acceso);
  const nueva = await r.leerDesde('permisos:1');
  assert.equal(nueva.clase, 'ok');
  if (nueva.clase !== 'ok') return;
  assert.deepEqual(nueva.hechos.map((h) => h.id), ['permisos:2']);
  assert.equal(nueva.cursor, 'permisos:2');
});

test('CA-P18: un cursor mal formado, de otro origen o posterior al último da cursor_invalido sin rechazar', async () => {
  const r = nuevo();
  await r.registrar(acceso);
  for (const c of ['permisos:0', 'permisos:x', '', 'intake:1', 'permisos:2']) {
    assert.deepEqual(await r.leerDesde(c), { clase: 'cursor_invalido' }, c);
  }
});

test('CA-P18: 20 registros concurrentes reciben ids únicos y contiguos, y modificar lo leído no cambia el registro', async () => {
  const r = nuevo();
  const hechos = await Promise.all(Array.from({ length: 20 }, () => r.registrar(acceso)));
  assert.deepEqual(hechos.map((h) => h.id), Array.from({ length: 20 }, (_, i) => `permisos:${i + 1}`));
  const lectura = await r.leerDesde(null);
  assert.equal(lectura.clase, 'ok');
  if (lectura.clase !== 'ok') return;
  (lectura.hechos as HechoPermisos[]).length = 0;
  const otra = await r.leerDesde(null);
  assert.equal(otra.clase === 'ok' ? otra.hechos.length : -1, 20);
});

test('CA-P18: RegistroAccesos cumple FuenteHechos<HechoPermisos> y registrar rechaza id, origen, en y claves de contenido (typecheck)', async () => {
  const f: FuenteHechos<HechoPermisos> = new RegistroAccesos();
  assert.equal(typeof f.leerDesde, 'function');
  const r = nuevo();
  const base = { pedidoId: 'P-0003', usuario: 'ana', accion: 'acceso_permitido' } as const;
  // @ts-expect-error id lo pone el registro
  await r.registrar({ ...base, id: 'permisos:9' });
  // @ts-expect-error origen lo pone el registro
  await r.registrar({ ...base, origen: 'permisos' });
  // @ts-expect-error en lo pone el registro
  await r.registrar({ ...base, en: RELOJ });
  // @ts-expect-error el hecho no lleva contenido
  await r.registrar({ ...base, cuerpo: 'x' });
});

test('CA-U16: registrar un listado guarda exactamente id, origen, en, usuario, accion y cantidad, congelado y con cursor contiguo', async () => {
  const r = nuevo();
  const a = await r.registrar(acceso);
  const l = await r.registrar({ usuario: 'carla', accion: 'listado', cantidad: 4 });
  const vacio = await r.registrar({ usuario: null, accion: 'listado', cantidad: 0 });
  assert.deepEqual(l, { id: 'permisos:2', origen: 'permisos', en: RELOJ, usuario: 'carla', accion: 'listado', cantidad: 4 });
  assert.deepEqual(Object.keys(l), ['id', 'origen', 'en', 'usuario', 'accion', 'cantidad']);
  assert.deepEqual(vacio, { id: 'permisos:3', origen: 'permisos', en: RELOJ, usuario: null, accion: 'listado', cantidad: 0 });
  assert.ok(Object.isFrozen(l) && Object.isFrozen(vacio));
  assert.deepEqual(Object.keys(a), ['id', 'origen', 'en', 'pedidoId', 'usuario', 'accion']);
  const leidos = await r.leerDesde(null);
  assert.equal(leidos.clase === 'ok' ? leidos.hechos.length : -1, 3);
  assert.equal(leidos.clase === 'ok' ? leidos.cursor : null, 'permisos:3');
});
