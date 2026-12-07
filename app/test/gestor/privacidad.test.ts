import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVES_CONTENIDO } from '../../src/contrato/index.ts';
import type { ComandoGestor } from '../../src/contrato/index.ts';
import { crearGestor } from '../../src/gestor/gestor.ts';

const BASE = ['origen', 'en', 'pedidoId', 'requestId', 'actor', 'de', 'a', 'accion'];
const CLAVES: Readonly<Record<string, readonly string[]>> = {
  ingresado: [...BASE, 'tipo'],
  ruta_asignada: [...BASE, 'ruta'],
  tomado: BASE,
  escalado: BASE,
  datos_pedidos: [...BASE, 'faltan'],
  version_subida: BASE,
  listo: BASE,
  completado: BASE,
};

test('los hechos de ejecutar tienen exactamente las claves de su acción y ninguna de contenido', async () => {
  const g = crearGestor();
  const p = { requestId: 'r1', pedidoId: 'P-0042' } as const;
  const comandos: readonly ComandoGestor[] = [
    { ...p, tipo: 'ingresar', tipoPedido: 'nda' }, { ...p, tipo: 'asignar_ruta', ruta: 'plantilla' },
    { ...p, tipo: 'tomar', por: 'carla' }, { ...p, tipo: 'escalar', por: 'carla' },
    { ...p, tipo: 'pedir_datos', por: 'carla', faltan: ['plazo'] },
    { ...p, tipo: 'subir_version', por: 'carla', sha256: 'a'.repeat(64), bytes: 1 },
    { ...p, tipo: 'marcar_listo', por: 'carla' }, { ...p, tipo: 'completar', por: 'carla' },
  ];
  const acciones = new Set<string>();
  for (const c of comandos) {
    const d = await g.ejecutar(c);
    assert.equal(d.clase, 'aplicado');
    if (d.clase !== 'aplicado') return;
    acciones.add(d.hecho.accion);
    assert.deepEqual(Object.keys(d.hecho).sort(), [...(CLAVES[d.hecho.accion] ?? [])].sort());
    for (const k of CLAVES_CONTENIDO) assert.equal(k in d.hecho, false, k);
  }
  assert.deepEqual([...acciones].sort(), Object.keys(CLAVES).sort());
});

test('los hechos de leerDesde tienen exactamente las claves de su acción y ninguna de contenido', async () => {
  const r = await crearGestor().leerDesde(null);
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.ok(r.hechos.length > 0);
  for (const h of r.hechos) {
    assert.deepEqual(Object.keys(h).sort(), [...(CLAVES[h.accion] ?? []), 'id'].sort(), h.id);
    for (const k of CLAVES_CONTENIDO) assert.equal(k in h, false, `${h.id} tiene ${k}`);
  }
});
