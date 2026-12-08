import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CLAVES_CONTENIDO } from '../../src/contrato/index.ts';
import type { ComandoGestor } from '../../src/contrato/index.ts';
import { crearGestorEnMemoria, crearRepositorioEnMemoria } from '../../src/gestor/memoria.ts';
import { usuarioPorId } from '../permisos-falso.ts';

const ID = 'P-0042';
const AHORA = '2026-12-02T10:00:00.000Z';
const nuevo = async () => {
  const g = crearGestorEnMemoria({ ahora: () => AHORA, usuario: usuarioPorId });
  await g.ejecutar({ tipo: 'ingresar', requestId: 'i1', pedidoId: ID, tipoPedido: 'nda' });
  await g.ejecutar({ tipo: 'asignar_ruta', requestId: 'a1', pedidoId: ID, ruta: 'plantilla' });
  return g;
};
const cmd = (tipo: 'tomar' | 'escalar' | 'marcar_listo' | 'completar', por: 'carla' | 'pablo' | 'julia' | 'tomas', requestId: string): ComandoGestor =>
  ({ tipo, requestId, pedidoId: ID, por });
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

test('CA-F14: ingresar y asignar ruta dejan el pedido en la cola; tomar lo saca', async () => {
  const g = await nuevo();
  assert.deepEqual((await g.cola('plantilla')).map((p) => p.id), [ID]);
  assert.deepEqual(await g.cola('redaccion'), []);
  const julia = await g.ejecutar(cmd('tomar', 'julia', 't0'));
  assert.equal(julia.clase, 'error');
  if (julia.clase === 'error') assert.equal(julia.error, 'otra_tarea');
  assert.equal((await g.cola('plantilla')).length, 1);
  const carla = await g.ejecutar(cmd('tomar', 'carla', 't1'));
  assert.equal(carla.clase, 'aplicado');
  assert.deepEqual(await g.cola('plantilla'), []);
  const p = await g.pedido(ID);
  assert.ok(p !== undefined && 'responsable' in p && p.responsable === 'carla');
  const pablo = await g.ejecutar(cmd('tomar', 'pablo', 't2'));
  assert.equal(pablo.clase, 'error');
  if (pablo.clase === 'error') assert.deepEqual(pablo, { clase: 'error', error: 'ya_tomado', responsable: 'carla' });
});

test('CA-F14: el mismo requestId da sin_cambio y no suma hecho', async () => {
  const g = await nuevo();
  await g.ejecutar(cmd('tomar', 'carla', 't1'));
  const antes = await g.leerDesde(null);
  const d = await g.ejecutar(cmd('tomar', 'carla', 't1'));
  assert.equal(d.clase, 'sin_cambio');
  const despues = await g.leerDesde(null);
  assert.ok(antes.clase === 'ok' && despues.clase === 'ok');
  if (antes.clase === 'ok' && despues.clase === 'ok') {
    assert.equal(despues.hechos.length, antes.hechos.length);
    assert.equal(despues.hechos.filter((h) => h.accion === 'tomado').length, 1);
  }
});

test('CA-F15: escalar deja revisión especializada sin responsable; fuera de plantilla es transicion_invalida', async () => {
  const g = await nuevo();
  await g.ejecutar(cmd('tomar', 'carla', 't1'));
  assert.equal((await g.ejecutar(cmd('escalar', 'carla', 'e1'))).clase, 'aplicado');
  const p = await g.pedido(ID);
  assert.ok(p !== undefined && p.estado === 'en_revision_especializada' && p.responsable === null);
  assert.deepEqual((await g.cola('revision_especializada')).map((x) => x.id), [ID]);
  assert.equal((await g.ejecutar(cmd('tomar', 'tomas', 't3'))).clase, 'aplicado');
  const otra = await g.ejecutar(cmd('escalar', 'tomas', 'e2'));
  assert.equal(otra.clase, 'error');
  if (otra.clase === 'error') assert.equal(otra.error, 'transicion_invalida');
});

test('CA-F16: subir_version de un no responsable da no_es_responsable', async () => {
  const g = await nuevo();
  await g.ejecutar(cmd('tomar', 'carla', 't1'));
  const d = await g.ejecutar({ tipo: 'subir_version', requestId: 's1', pedidoId: ID, por: 'pablo', sha256: 'a'.repeat(64), bytes: 1 });
  assert.equal(d.clase, 'error');
  if (d.clase === 'error') assert.equal(d.error, 'no_es_responsable');
});

test('CA-F17: completar antes de listo es transicion_invalida; listo y completar aplican', async () => {
  const g = await nuevo();
  await g.ejecutar(cmd('tomar', 'carla', 't1'));
  const antes = await g.ejecutar(cmd('completar', 'carla', 'c0'));
  assert.equal(antes.clase, 'error');
  if (antes.clase === 'error') assert.equal(antes.error, 'transicion_invalida');
  assert.equal((await g.ejecutar(cmd('marcar_listo', 'carla', 'l1'))).clase, 'aplicado');
  assert.equal((await g.ejecutar(cmd('completar', 'carla', 'c1'))).clase, 'aplicado');
  assert.equal((await g.pedido(ID))?.estado, 'completado');
  assert.deepEqual((await g.pedidos()).map((p) => p.id), [ID]);
});

test('leerDesde: null, cursor válido, pasado del final y de otro origen', async () => {
  const g = await nuevo();
  await g.ejecutar(cmd('tomar', 'carla', 't1'));
  const todo = await g.leerDesde(null);
  assert.ok(todo.clase === 'ok');
  if (todo.clase !== 'ok') return;
  assert.deepEqual(todo.hechos.map((h) => h.id), ['gestor:1', 'gestor:2', 'gestor:3']);
  assert.equal(todo.cursor, 'gestor:3');
  const resto = await g.leerDesde('gestor:1');
  assert.ok(resto.clase === 'ok');
  if (resto.clase === 'ok') assert.deepEqual(resto.hechos.map((h) => h.id), ['gestor:2', 'gestor:3']);
  const fin = await g.leerDesde('gestor:3');
  assert.deepEqual(fin, { clase: 'ok', hechos: [], cursor: 'gestor:3' });
  assert.deepEqual(await g.leerDesde('gestor:4'), { clase: 'cursor_invalido' });
  assert.deepEqual(await g.leerDesde('intake:1'), { clase: 'cursor_invalido' });
  assert.deepEqual(await g.leerDesde('gestor:0'), { clase: 'cursor_invalido' });
});

test('los hechos tienen las claves de su acción y ninguna de contenido', async () => {
  const g = await nuevo();
  await g.ejecutar(cmd('tomar', 'carla', 't1'));
  const r = await g.leerDesde(null);
  assert.ok(r.clase === 'ok');
  if (r.clase !== 'ok') return;
  const base = ['id', 'origen', 'en', 'pedidoId', 'requestId', 'actor', 'de', 'a', 'accion'];
  const extra: Record<string, string[]> = { ingresado: ['tipo'], ruta_asignada: ['ruta'], tomado: [] };
  for (const h of r.hechos) {
    assert.deepEqual(Object.keys(h).sort(), [...base, ...(extra[h.accion] ?? [])].sort());
    for (const k of CLAVES_CONTENIDO) assert.equal(k in h, false, k);
  }
});

test('repositorio: vacío, versiones 1 y 2, vigente y copias', async () => {
  const r = crearRepositorioEnMemoria({ ahora: () => AHORA });
  assert.deepEqual(await r.subirVersion({ requestId: 'v0', pedidoId: ID, por: 'carla', contenido: new Uint8Array() }), { clase: 'error', error: 'contenido_vacio' });
  assert.equal(await r.vigente(ID), undefined);
  const b1 = new Uint8Array([1, 2, 3]);
  const s1 = await r.subirVersion({ requestId: 'v1', pedidoId: ID, por: 'carla', contenido: b1 });
  assert.ok(s1.clase === 'subida');
  if (s1.clase === 'subida') {
    assert.equal(s1.version.version, 1);
    assert.equal(s1.version.sha256, sha(b1));
    assert.equal(s1.version.bytes, 3);
    assert.equal(s1.version.subidoPor, 'carla');
    assert.equal(s1.version.en, AHORA);
    assert.equal(s1.version.link, `interno:documentos/${ID}/v1`);
  }
  const s2 = await r.subirVersion({ requestId: 'v2', pedidoId: ID, por: 'carla', contenido: new Uint8Array([9]) });
  assert.ok(s2.clase === 'subida' && s2.version.version === 2);
  assert.equal((await r.vigente(ID))?.version, 2);
  assert.deepEqual((await r.historial(ID)).map((v) => v.version), [1, 2]);
  b1[0] = 99;
  const c = await r.contenido(ID, 1);
  assert.deepEqual([...(c ?? [])], [1, 2, 3]);
  c![0] = 77;
  assert.deepEqual([...((await r.contenido(ID, 1)) ?? [])], [1, 2, 3]);
  assert.equal(await r.contenido(ID, 5), undefined);
});

test('repositorio: mismo requestId y contenido es sin_cambio; con otro contenido, request_id_reusado', async () => {
  const r = crearRepositorioEnMemoria();
  const s = await r.subirVersion({ requestId: 'v1', pedidoId: ID, por: 'carla', contenido: new Uint8Array([1]) });
  const dup = await r.subirVersion({ requestId: 'v1', pedidoId: ID, por: 'carla', contenido: new Uint8Array([1]) });
  assert.ok(s.clase === 'subida');
  if (s.clase === 'subida') assert.deepEqual(dup, { clase: 'sin_cambio', motivo: 'repetido', version: s.version });
  assert.deepEqual(await r.subirVersion({ requestId: 'v1', pedidoId: ID, por: 'carla', contenido: new Uint8Array([2]) }), { clase: 'error', error: 'request_id_reusado' });
  assert.equal((await r.historial(ID)).length, 1);
});

test('repositorio: el requestId se revisa por pedido, igual que en el Gestor: el mismo en dos pedidos da dos versiones subida', async () => {
  const r = crearRepositorioEnMemoria();
  const a = await r.subirVersion({ requestId: 'R', pedidoId: ID, por: 'carla', contenido: new Uint8Array([1]) });
  const b = await r.subirVersion({ requestId: 'R', pedidoId: 'P-0043', por: 'carla', contenido: new Uint8Array([2]) });
  assert.ok(a.clase === 'subida' && b.clase === 'subida', JSON.stringify([a, b]));
  assert.equal((await r.historial(ID)).length, 1);
  assert.equal((await r.historial('P-0043')).length, 1);
  assert.deepEqual([...((await r.contenido('P-0043', 1)) ?? [])], [2]);
  // En cada pedido sigue valiendo: mismo contenido es sin_cambio y otro contenido es request_id_reusado.
  assert.equal((await r.subirVersion({ requestId: 'R', pedidoId: 'P-0043', por: 'carla', contenido: new Uint8Array([2]) })).clase, 'sin_cambio');
  assert.deepEqual(await r.subirVersion({ requestId: 'R', pedidoId: 'P-0043', por: 'carla', contenido: new Uint8Array([3]) }), { clase: 'error', error: 'request_id_reusado' });
  assert.deepEqual(await r.subirVersion({ requestId: 'R', pedidoId: ID, por: 'carla', contenido: new Uint8Array([9]) }), { clase: 'error', error: 'request_id_reusado' });
  assert.equal((await r.historial('P-0043')).length, 1);
});
