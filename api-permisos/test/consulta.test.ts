import test from 'node:test';
import assert from 'node:assert/strict';
import { FICHAS, rolSobre, usuarioPorId } from '../../app/src/contrato/index.ts';
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
import { AVISO_LECTURA, AVISO_REGISTRO, consultarEstado } from '../src/consulta.ts';
import { RELOJ_FIJO, TRAMPAS, depsFicticias, registroFijo } from './ayudas.ts';

const NO_ENCONTRADO = { clase: 'no_encontrado' };
const CUATRO = ['estado', 'falta', 'id', 'responsable'];

test('CA-P5: ana sobre P-0003 da ok con id, estado, responsable y falta de la ficha', async () => {
  const { deps } = depsFicticias();
  assert.deepEqual(await consultarEstado('P-0003', 'ana', deps), {
    clase: 'ok', cuerpo: { id: 'P-0003', estado: 'en_triage', responsable: null, falta: [] },
  });
});

test('CA-P7: sin X-User, con zoe, con Ana, con «ana, beto» y con ana sobre P-0004 da no_encontrado', async () => {
  const { deps } = depsFicticias();
  for (const [x, id] of [[undefined, 'P-0003'], ['zoe', 'P-0003'], ['Ana', 'P-0003'], ['ana, beto', 'P-0003'], ['ana', 'P-0004']] as const) {
    assert.deepEqual(await consultarEstado(id, x, deps), NO_ENCONTRADO, `${String(x)} ${id}`);
  }
});

test('CA-P8: los cuatro roles reciben exactamente sus claves y rolSobre confirma cada rol', async () => {
  const { deps } = depsFicticias();
  const tabla = [
    ['ana', 'P-0003', 'solicitante', 'ok', CUATRO],
    ['beto', 'P-0003', 'otro_empleado', 'no_encontrado', []],
    ['carla', 'P-0004', 'legales_responsable', 'ok', CUATRO],
    ['julia', 'P-0004', 'legales_otro', 'ok', CUATRO],
  ] as const;
  for (const [u, pedido, rol, clase, claves] of tabla) {
    const usuario = usuarioPorId(u);
    const ficha = Object.values(FICHAS).find((f) => f.id === pedido);
    assert.ok(usuario !== undefined && ficha !== undefined);
    assert.equal(rolSobre(usuario, ficha), rol);
    const r = await consultarEstado(pedido, u, deps);
    assert.equal(r.clase, clase);
    assert.deepEqual(r.clase === 'ok' ? Object.keys(r.cuerpo).sort() : [], claves, u);
  }
  const carla = await consultarEstado('P-0004', 'carla', deps);
  assert.equal(carla.clase === 'ok' ? carla.cuerpo.responsable : undefined, 'carla');
});

test('CA-P8: sofia en P-0004, tomas en P-0006, ana y pablo en P-0008 ven el estado; ana en P-0004 no', async () => {
  const { deps } = depsFicticias();
  for (const [u, id] of [['sofia', 'P-0004'], ['tomas', 'P-0006'], ['ana', 'P-0008'], ['pablo', 'P-0008']] as const) {
    const r = await consultarEstado(id, u, deps);
    assert.equal(r.clase, 'ok', `${u} ${id}`);
    assert.deepEqual(r.clase === 'ok' ? Object.keys(r.cuerpo).sort() : [], CUATRO);
    if (id === 'P-0008' && r.clase === 'ok') assert.equal(r.cuerpo.responsable, 'pablo');
  }
  assert.deepEqual(await consultarEstado('P-0004', 'ana', deps), NO_ENCONTRADO);
});

test('CA-P12: si ficha rechaza, da no_encontrado, registra acceso_denegado y avisa una línea fija sin el error ni el ID', async () => {
  const lectura: LecturaEstado = { ficha: async () => { throw new Error(TRAMPAS.error); } };
  const { deps, registro, avisos } = depsFicticias({ lectura });
  assert.deepEqual(await consultarEstado('P-0003', 'ana', deps), NO_ENCONTRADO);
  assert.deepEqual(avisos, [AVISO_LECTURA]);
  const l = await registro.leerDesde(null);
  assert.deepEqual(l.clase === 'ok' ? l.hechos.map((h) => [h.usuario, h.accion]) : [], [['ana', 'acceso_denegado']]);
  assert.ok(!avisos.join('').includes('P-0003'));
});

test('CA-P13: si registrar rechaza, da no_encontrado aunque el usuario tenga permiso y avisa una línea fija', async () => {
  const { deps, avisos } = depsFicticias({ registro: { registrar: async () => { throw new Error('x'); } } });
  assert.deepEqual(await consultarEstado('P-0003', 'ana', deps), NO_ENCONTRADO);
  assert.deepEqual(avisos, [AVISO_REGISTRO]);
});

test('CA-P15: ficha se llama aunque falte el usuario o sea desconocido, y denegado e inexistente registran un hecho cada uno', async () => {
  const llamadas: string[] = [];
  const lectura: LecturaEstado = {
    ficha: async (id): Promise<FichaEstado | undefined> => { llamadas.push(id); return Object.values(FICHAS).find((f) => f.id === id); },
  };
  const { deps, registro } = depsFicticias({ lectura });
  await consultarEstado('P-0003', undefined, deps);
  await consultarEstado('P-0003', 'zoe', deps);
  await consultarEstado('P-0003', 'beto', deps);
  await consultarEstado('P-9999', 'beto', deps);
  assert.deepEqual(llamadas, ['P-0003', 'P-0003', 'P-0003', 'P-9999']);
  const l = await registro.leerDesde(null);
  assert.equal(l.clase === 'ok' ? l.hechos.length : -1, 4);
});

test('CA-P16: cada consulta registra un solo hecho con usuario, pedido, resultado y en; usuario null si no se resuelve', async () => {
  const tabla = [
    ['ana', 'P-0003', 'ana', 'acceso_permitido'],
    ['beto', 'P-0003', 'beto', 'acceso_denegado'],
    ['beto', 'P-9999', 'beto', 'acceso_denegado'],
    [undefined, 'P-0003', null, 'acceso_denegado'],
    ['zoe', 'P-0003', null, 'acceso_denegado'],
  ] as const;
  const registro = registroFijo();
  const { deps } = depsFicticias({ registro });
  let n = 0;
  for (const [x, pedido, usuario, accion] of tabla) {
    await consultarEstado(pedido, x, deps);
    n += 1;
    const l = await registro.leerDesde(null);
    assert.ok(l.clase === 'ok');
    assert.equal(l.hechos.length, n);
    assert.deepEqual(l.hechos.at(-1), { id: `permisos:${n}`, origen: 'permisos', en: RELOJ_FIJO, pedidoId: pedido, usuario, accion });
  }
});
