import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { RUTAS } from '../../src/contrato/index.ts';
import { crearGestor } from '../../src/gestor/gestor.ts';
import { abrirStore } from '../../../intake/src/store.ts';
import { leerBandeja } from '../../../intake/src/bandeja.ts';
import { relojFijo } from './ayudas.ts';

const DEMO = fileURLToPath(new URL('../../../intake/fixtures/bandeja-demo', import.meta.url));
const store = abrirStore(':memory:');
after(() => store.cerrar());

const { mensajes, errores } = await leerBandeja(DEMO);
store.procesarNuevos({ mensajes, errores });
const g = crearGestor({ intake: store, ahora: relojFijo() });

test('CA-T29: la bandeja de demo deja los 9 derivados en colas por ruta y P-0009 y P-0011 afuera', async () => {
  const r = await g.sincronizar();
  assert.equal(r.clase, 'ok');
  assert.deepEqual(r.clase === 'ok' && r.rechazados, []);
  const colas = await Promise.all(RUTAS.map((ruta) => g.cola(ruta)));
  const enCola = colas.flat().map((p) => p.id);
  assert.equal(enCola.length, 9);
  assert.equal(new Set(enCola).size, 9);
  assert.equal(enCola.includes('P-0009'), false);
  assert.equal(enCola.includes('P-0011'), false);
  for (const [i, ruta] of RUTAS.entries()) {
    for (const p of colas[i] ?? []) assert.equal((await g.ficha(p.id))?.estado, `en_${ruta}`);
  }
  assert.deepEqual(colas.map((c) => c.map((p) => p.id)), [
    ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008'],
    ['P-0002', 'P-0004'],
    ['P-0003', 'P-0010'],
  ]);
  assert.deepEqual(RUTAS, ['plantilla', 'redaccion', 'revision_especializada']);
  const f9 = await g.ficha('P-0009');
  assert.deepEqual([f9?.estado, f9?.falta], ['incompleto', ['plazo']]);
  const f11 = await g.ficha('P-0011');
  assert.deepEqual([f11?.estado, f11?.falta], ['incompleto', ['tipo']]);
  assert.deepEqual((await g.ficha('P-0002'))?.solicitantes, ['martin.ruiz@empresa.test', 'sofia.paz@empresa.test']);
  const h = await g.leerDesde(null);
  assert.equal(h.clase === 'ok' && h.hechos.length, 18);
});

test('CA-T29: un segundo sincronizar sobre la demo no cambia nada', async () => {
  await g.sincronizar();
  const antes = JSON.stringify([await g.leerDesde(null), ...(await Promise.all(RUTAS.map((r) => g.cola(r))))]);
  const r = await g.sincronizar();
  assert.deepEqual(r, { clase: 'ok', cursor: r.clase === 'ok' ? r.cursor : null, rechazados: [] });
  assert.equal(JSON.stringify([await g.leerDesde(null), ...(await Promise.all(RUTAS.map((x) => g.cola(x))))]), antes);
});
