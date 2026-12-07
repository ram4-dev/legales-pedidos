import test from 'node:test';
import assert from 'node:assert/strict';
import { AVISO_CONTENIDO, consultarPedido } from '../src/consulta.ts';
import type { RespuestaPedido } from '../src/consulta.ts';
import type { LecturaContenido } from '../../app/src/contrato/index.ts';
import { DETALLE_P0004, TRAMPAS_CONTENIDO, contenidoFicticio, contenidoTrampa, depsFicticias } from './ayudas.ts';

const claves = (r: RespuestaPedido): string[] | 'no_encontrado' => (r.clase === 'ok' ? Object.keys(r.cuerpo).sort() : 'no_encontrado');
const CUATRO = ['estado', 'falta', 'id', 'responsable'];
const SEIS = ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable'];

// CA-F22: tabla de 05 §3.3 (P-0004: solicitantes laura y sofia, responsable carla)
const TABLA: readonly [string, string | undefined, string, string[] | 'no_encontrado'][] = [
  ['responsable', 'carla', 'P-0004', SEIS],
  ['solicitante', 'laura', 'P-0004', CUATRO],
  ['otra de Legales', 'pablo', 'P-0004', CUATRO],
  ['otro empleado', 'beto', 'P-0004', 'no_encontrado'],
  ['solicitante de otro pedido', 'martin', 'P-0004', 'no_encontrado'],
  ['admin', 'irene', 'P-0004', 'no_encontrado'],
  ['desconocido', 'nadie', 'P-0004', 'no_encontrado'],
  ['sin X-User', undefined, 'P-0004', 'no_encontrado'],
  ['inexistente', 'carla', 'P-9999', 'no_encontrado'],
];

test('CA-F22: claves exactas de GET /pedidos/{id} por rol, y 404 para el resto', async () => {
  for (const [nombre, u, id, esperado] of TABLA) {
    const { deps } = depsFicticias({ contenido: contenidoFicticio() });
    assert.deepEqual(claves(await consultarPedido(id, u, deps)), esperado, nombre);
  }
});

test('CA-F22: el responsable recibe campos, versiones y adjuntos; el orden de claves es id, estado, responsable, falta, contenido, adjuntos', async () => {
  const { deps } = depsFicticias({ contenido: contenidoFicticio() });
  const r = await consultarPedido('P-0004', 'carla', deps);
  assert.ok(r.clase === 'ok');
  assert.deepEqual(Object.keys(r.cuerpo), ['id', 'estado', 'responsable', 'falta', 'contenido', 'adjuntos']);
  assert.deepEqual(r.cuerpo.contenido, DETALLE_P0004.contenido);
  assert.deepEqual(r.cuerpo.adjuntos, DETALLE_P0004.adjuntos);
});

test('CA-F22: la fuente de contenido no se lee para quien no ve contenido', async () => {
  const contenido = contenidoFicticio();
  const { deps } = depsFicticias({ contenido });
  for (const u of ['laura', 'sofia', 'pablo', 'julia', 'beto', 'irene', 'martin', 'nadie', undefined]) await consultarPedido('P-0004', u, deps);
  await consultarPedido('P-9999', 'carla', deps);
  assert.deepEqual(contenido.llamadas, []);
  await consultarPedido('P-0004', 'carla', deps);
  assert.deepEqual(contenido.llamadas, ['P-0004']);
});

test('CA-F22: cada consulta deja un solo hecho, permitido o denegado', async () => {
  const { deps, registro } = depsFicticias({ contenido: contenidoFicticio() });
  for (const [, u, id] of TABLA) await consultarPedido(id, u, deps);
  const l = await registro.leerDesde(null);
  assert.ok(l.clase === 'ok');
  assert.equal(l.hechos.length, TABLA.length);
  assert.deepEqual(l.hechos.map((h) => h.accion), ['acceso_permitido', 'acceso_permitido', 'acceso_permitido', ...Array(6).fill('acceso_denegado')]);
});

test('CA-F22: sin fuente de contenido, el responsable recibe contenido y adjuntos vacíos; sin detalle para el ID, lo mismo', async () => {
  const vacio = { contenido: { campos: {}, versiones: [] }, adjuntos: [] };
  const { deps } = depsFicticias();
  const r = await consultarPedido('P-0004', 'carla', deps);
  assert.ok(r.clase === 'ok');
  assert.deepEqual({ contenido: r.cuerpo.contenido, adjuntos: r.cuerpo.adjuntos }, vacio);
  const { deps: d2 } = depsFicticias({ contenido: { detalle: async () => undefined } });
  const r2 = await consultarPedido('P-0004', 'carla', d2);
  assert.ok(r2.clase === 'ok');
  assert.deepEqual({ contenido: r2.cuerpo.contenido, adjuntos: r2.cuerpo.adjuntos }, vacio);
});

test('CA-F25: si la fuente de contenido falla, el responsable recibe no_encontrado y una sola línea fija', async () => {
  const contenido: LecturaContenido = { detalle: async () => { throw new Error('secreto-trampa-9c1d'); } };
  const { deps, avisos } = depsFicticias({ contenido });
  assert.deepEqual(await consultarPedido('P-0004', 'carla', deps), { clase: 'no_encontrado' });
  assert.deepEqual(avisos, [AVISO_CONTENIDO]);
  assert.equal(AVISO_CONTENIDO, 'api-permisos: falló la lectura de contenido');
});

test('CA-F31: una fuente con claves extra no deja salir nada fuera de las claves de la spec', async () => {
  const { deps } = depsFicticias({ contenido: contenidoTrampa() });
  const r = await consultarPedido('P-0004', 'carla', deps);
  assert.ok(r.clase === 'ok');
  const c = r.cuerpo.contenido;
  assert.ok(c !== undefined);
  assert.deepEqual(Object.keys(c).sort(), ['campos', 'versiones']);
  assert.deepEqual(c.campos, DETALLE_P0004.contenido.campos);   // sin texto, datos ni plazo numérico
  assert.deepEqual(c.versiones, DETALLE_P0004.contenido.versiones);
  assert.deepEqual(Object.keys(c.versiones[0] ?? {}), ['pedidoId', 'version', 'sha256', 'bytes', 'subidoPor', 'en', 'link']);
  assert.deepEqual(r.cuerpo.adjuntos, DETALLE_P0004.adjuntos);
  assert.deepEqual(Object.keys(r.cuerpo.adjuntos?.[0] ?? {}), ['nombre', 'tipoMime', 'bytes']);
  const texto = JSON.stringify(r.cuerpo);
  for (const t of Object.values(TRAMPAS_CONTENIDO)) assert.ok(!texto.includes(t), t);
});
