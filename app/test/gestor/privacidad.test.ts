import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUTAS } from '../../src/contrato/index.ts';
import type { ComandoGestor } from '../../src/contrato/index.ts';
import { creado, derivado, gestorCon } from './ayudas.ts';

const BASE = ['id', 'origen', 'en', 'pedidoId', 'requestId', 'actor', 'de', 'a', 'accion'];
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
const TRAMPA = 'TRAMPA-CLAUSULA-SECRETA-7731';

test('CA-T26: cada hecho del Gestor tiene exactamente las claves de su acción y ninguna de contenido', async () => {
  const { g } = gestorCon(
    creado('P-0001', 'nda'), derivado('P-0001', 'nda'), creado('P-0002', 'proveedor'), derivado('P-0002', 'proveedor'),
  );
  await g.sincronizar();
  const ejecutar = async (c: ComandoGestor): Promise<void> => { assert.equal((await g.ejecutar(c)).clase, 'aplicado', JSON.stringify(c)); };
  await ejecutar({ tipo: 'tomar', requestId: 'a1', pedidoId: 'P-0001', por: 'carla' });
  await ejecutar({ tipo: 'escalar', requestId: 'a2', pedidoId: 'P-0001', por: 'carla' });
  await ejecutar({ tipo: 'tomar', requestId: 'a3', pedidoId: 'P-0002', por: 'julia' });
  await ejecutar({ tipo: 'pedir_datos', requestId: 'a4', pedidoId: 'P-0002', por: 'julia', faltan: ['plazo'] });
  assert.equal((await g.subirDocumento({ requestId: 'a5', pedidoId: 'P-0002', por: 'julia', contenido: new TextEncoder().encode('texto') })).clase, 'aplicado');
  await ejecutar({ tipo: 'pedir_datos', requestId: 'a6', pedidoId: 'P-0002', por: 'julia', faltan: [] });
  await ejecutar({ tipo: 'marcar_listo', requestId: 'a7', pedidoId: 'P-0002', por: 'julia' });
  await ejecutar({ tipo: 'completar', requestId: 'a8', pedidoId: 'P-0002', por: 'julia' });
  const r = await g.leerDesde(null);
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.deepEqual([...new Set(r.hechos.map((h) => h.accion))].sort(), Object.keys(CLAVES).sort(), 'recorre las 8 acciones');
  for (const h of r.hechos) {
    assert.deepEqual(Object.keys(h).sort(), [...(CLAVES[h.accion] ?? [])].sort(), h.id);
    for (const k of ['asunto', 'cuerpo', 'campos', 'adjuntos', 'texto', 'idOrigen']) assert.equal(k in h, false, `${h.id} tiene ${k}`);
  }
});

test('CA-T26: la cadena trampa de un documento no aparece en hechos, fichas, colas ni resultados', async () => {
  const { g } = gestorCon(creado('P-0001', 'nda'), derivado('P-0001', 'nda'));
  await g.sincronizar();
  const salidas: unknown[] = [];
  salidas.push(await g.ejecutar({ tipo: 'tomar', requestId: 'a1', pedidoId: 'P-0001', por: 'carla' }));
  const bytes = new TextEncoder().encode(TRAMPA);
  salidas.push(await g.subirDocumento({ requestId: 'a2', pedidoId: 'P-0001', por: 'carla', contenido: bytes }));
  salidas.push(await g.subirDocumento({ requestId: 'a2', pedidoId: 'P-0001', por: 'carla', contenido: bytes }));
  salidas.push(await g.subirDocumento({ requestId: 'a2', pedidoId: 'P-0001', por: 'carla', contenido: new TextEncoder().encode(`${TRAMPA}-otro`) }));
  salidas.push(await g.subirDocumento({ requestId: 'a3', pedidoId: 'P-0001', por: 'pablo', contenido: bytes }));
  salidas.push(await g.leerDesde(null), await g.ficha('P-0001'));
  for (const ruta of RUTAS) salidas.push(await g.cola(ruta));
  salidas.push(await g.documentos.vigente('P-0001'), await g.documentos.historial('P-0001'));
  for (const s of salidas) assert.equal(JSON.stringify(s).includes(TRAMPA), false);
  // el contenido solo sale por documentos.contenido
  assert.deepEqual(await g.documentos.contenido('P-0001', 1), bytes);
});
