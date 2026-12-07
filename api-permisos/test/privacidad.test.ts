import test from 'node:test';
import assert from 'node:assert/strict';
import { consultarEstado, consultarPedido } from '../src/consulta.ts';
import { TRAMPAS, TRAMPAS_CONTENIDO, contenidoFicticio, contenidoTrampa, depsFicticias, lecturaTrampa } from './ayudas.ts';

const CONSULTAS = [['ana', 'P-0003'], ['beto', 'P-0003'], ['carla', 'P-0004'], ['julia', 'P-0004']] as const;
const SALIDAS_PROHIBIDAS = [TRAMPAS.contenido, TRAMPAS.adjunto, TRAMPAS.cuerpo, '@'];

test('CA-P9: una ficha con contenido, adjuntos y cuerpo trampa no los deja salir en la respuesta de ningún rol, ni solicitantes ni correos', async () => {
  const { deps } = depsFicticias({ lectura: lecturaTrampa() });
  for (const [u, id] of CONSULTAS) {
    const r = await consultarEstado(id, u, deps);
    const texto = JSON.stringify(r.clase === 'ok' ? r.cuerpo : {});
    for (const prohibido of SALIDAS_PROHIBIDAS) assert.ok(!texto.includes(prohibido), `${u}: ${prohibido}`);
    for (const clave of ['contenido', 'adjuntos', 'cuerpo', 'solicitantes']) assert.ok(!texto.includes(`"${clave}"`), `${u}: ${clave}`);
  }
});

test('CA-P17: los hechos tienen exactamente id, origen, en, pedidoId, usuario y accion, sin cadenas trampa, correos ni el X-User desconocido', async () => {
  const { deps, registro } = depsFicticias({ lectura: lecturaTrampa() });
  for (const [u, id] of CONSULTAS) await consultarEstado(id, u, deps);
  await consultarEstado('P-0003', TRAMPAS.usuario, deps);
  await consultarEstado('P-0003', undefined, deps);
  const l = await registro.leerDesde(null);
  assert.ok(l.clase === 'ok');
  assert.equal(l.hechos.length, 6);
  for (const h of l.hechos) assert.deepEqual(Object.keys(h).sort(), ['accion', 'en', 'id', 'origen', 'pedidoId', 'usuario']);
  const texto = JSON.stringify(l.hechos);
  for (const prohibido of [...Object.values(TRAMPAS), '@']) assert.ok(!texto.includes(prohibido), prohibido);
});

test('CA-F23: /estado no trae contenido ni adjuntos para nadie, ni para el responsable, aunque haya fuente conectada', async () => {
  const { deps } = depsFicticias({ contenido: contenidoTrampa() });
  const r = await consultarEstado('P-0004', 'carla', deps);
  assert.ok(r.clase === 'ok');
  assert.deepEqual(Object.keys(r.cuerpo).sort(), ['estado', 'falta', 'id', 'responsable']);
  const { deps: d2 } = depsFicticias({ contenido: contenidoFicticio() });
  const r2 = await consultarEstado('P-0004', 'carla', d2);
  assert.ok(r2.clase === 'ok');
  assert.ok(!('contenido' in r2.cuerpo) && !('adjuntos' in r2.cuerpo));
});

test('CA-F31: los hechos de consultarPedido tienen las seis claves y ningún texto del contenido', async () => {
  const { deps, registro } = depsFicticias({ contenido: contenidoTrampa() });
  for (const [u, id] of CONSULTAS) await consultarPedido(id, u, deps);
  const l = await registro.leerDesde(null);
  assert.ok(l.clase === 'ok');
  assert.equal(l.hechos.length, CONSULTAS.length);
  for (const h of l.hechos) assert.deepEqual(Object.keys(h).sort(), ['accion', 'en', 'id', 'origen', 'pedidoId', 'usuario']);
  const texto = JSON.stringify(l.hechos);
  for (const prohibido of [...Object.values(TRAMPAS_CONTENIDO), 'Acme', '@']) assert.ok(!texto.includes(prohibido), prohibido);
});
