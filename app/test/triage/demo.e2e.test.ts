import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Ruta } from '../../src/contrato/index.ts';
import { comandosDeTriage } from '../../src/triage/triage.ts';
import { abrirStore } from '../../../intake/src/store.ts';
import { leerBandeja } from '../../../intake/src/bandeja.ts';

const DEMO = fileURLToPath(new URL('../../../intake/fixtures/bandeja-demo', import.meta.url));
const store = abrirStore(':memory:');
after(() => store.cerrar());

test('la bandeja de demo deja los 9 derivados en su ruta y P-0009 y P-0011 sin comandos', async () => {
  const { mensajes, errores } = await leerBandeja(DEMO);
  store.procesarNuevos({ mensajes, errores });
  const r = await store.leerDesde(null);
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  const rutas = new Map<string, Ruta>();
  const comandosDe = new Map<string, number>();
  for (const h of r.hechos) {
    const cs = comandosDeTriage(h);
    comandosDe.set(h.pedidoId, (comandosDe.get(h.pedidoId) ?? 0) + cs.length);
    for (const c of cs) if (c.tipo === 'asignar_ruta') rutas.set(c.pedidoId, c.ruta);
  }
  const porRuta = (ruta: Ruta): string[] => [...rutas].filter(([, x]) => x === ruta).map(([id]) => id).sort();
  assert.deepEqual(porRuta('plantilla'), ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008']);
  assert.deepEqual(porRuta('redaccion'), ['P-0002', 'P-0004']);
  assert.deepEqual(porRuta('revision_especializada'), ['P-0003', 'P-0010']);
  assert.equal(rutas.size, 9);
  for (const id of ['P-0009', 'P-0011']) assert.equal(rutas.has(id), false, id);
  for (const id of ['P-0009', 'P-0011']) assert.equal(comandosDe.get(id), 0, id);   // tienen hechos, pero ningún comando
});
