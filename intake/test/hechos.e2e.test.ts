import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { leerBandeja } from '../src/bandeja.ts';
import { abrirStore } from '../src/store.ts';

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));
const { mensajes, errores } = await leerBandeja(DEMO);

test('CA-C16: sobre la bandeja de demo hay un hecho por evento, en orden, y los derivado_a_triage coinciden con las derivaciones', async () => {
  const s = abrirStore(':memory:');
  s.procesarNuevos({ mensajes, errores });
  const { eventos, derivaciones } = s.leerResultado();
  const r = await s.leerDesde(null);
  s.cerrar();
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.ok(eventos.length > 0);
  assert.equal(r.hechos.length, eventos.length);
  r.hechos.forEach((h, i) => {
    assert.equal(h.id, `intake:${i + 1}`);
    assert.equal(h.accion, eventos[i]?.accion);
    assert.equal(h.pedidoId, eventos[i]?.pedidoId);
    assert.equal(h.en, eventos[i]?.en);
  });
  assert.equal(r.cursor, `intake:${eventos.length}`);
  const derivados = r.hechos.flatMap((h) => (h.accion === 'derivado_a_triage' ? [{ pedidoId: h.pedidoId, tipo: h.tipo }] : []));
  assert.ok(derivados.length > 0);
  assert.deepEqual(derivados, derivaciones.map((d) => ({ pedidoId: d.pedidoId, tipo: d.tipo })));
});

test('CA-C13: sobre la bandeja de demo, leer en dos tandas da lo mismo que leer todo', async () => {
  const ordenados = [...mensajes].sort((a, b) =>
    a.recibidoEn !== b.recibidoEn ? (a.recibidoEn < b.recibidoEn ? -1 : 1) : a.idOrigen < b.idOrigen ? -1 : a.idOrigen > b.idOrigen ? 1 : 0);
  const mitad = Math.floor(ordenados.length / 2);
  const s = abrirStore(':memory:');
  s.procesarNuevos({ mensajes: ordenados.slice(0, mitad) });
  const primera = await s.leerDesde(null);
  assert.equal(primera.clase, 'ok');
  if (primera.clase !== 'ok') return;
  s.procesarNuevos({ mensajes: ordenados.slice(mitad), errores });
  const segunda = await s.leerDesde(primera.cursor);
  const todo = await s.leerDesde(null);
  s.cerrar();
  assert.equal(segunda.clase, 'ok');
  assert.equal(todo.clase, 'ok');
  if (segunda.clase !== 'ok' || todo.clase !== 'ok') return;
  assert.ok(primera.hechos.length > 0 && segunda.hechos.length > 0);
  assert.deepEqual([...primera.hechos, ...segunda.hechos], todo.hechos);
  assert.equal(segunda.cursor, todo.cursor);
});
