import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ESTADO_DE, FICHAS, HECHOS_EJEMPLO, huellaDe } from '../../src/contrato/index.ts';
import type { ComandoGestor, Ruta, TipoComando } from '../../src/contrato/index.ts';
import { crearGestor } from '../../src/gestor/gestor.ts';
import { crearRepositorioMock } from '../../src/gestor/documentos.ts';

const g = crearGestor({ ahora: () => '2026-12-02T10:00:00.000Z' });
const base = { requestId: 'r1', pedidoId: 'P-0042' } as const;

test('ejecutar refleja el comando: estado, responsable, faltantes, hecho y huella', async () => {
  const casos: readonly (readonly [ComandoGestor, string, string | null])[] = [
    [{ ...base, tipo: 'ingresar', tipoPedido: 'proveedor' }, 'en_triage', 'ingresado'],
    [{ ...base, tipo: 'asignar_ruta', ruta: 'redaccion' }, 'en_redaccion', 'ruta_asignada'],
    [{ ...base, tipo: 'tomar', por: 'carla' }, 'en_plantilla', 'tomado'],
    [{ ...base, tipo: 'pedir_datos', por: 'carla', faltan: ['plazo'] }, 'en_plantilla', 'datos_pedidos'],
    [{ ...base, tipo: 'subir_version', por: 'carla', sha256: 'a'.repeat(64), bytes: 3 }, 'en_plantilla', 'version_subida'],
    [{ ...base, tipo: 'escalar', por: 'carla' }, 'en_revision_especializada', 'escalado'],
    [{ ...base, tipo: 'marcar_listo', por: 'carla' }, 'listo_para_entrega', 'listo'],
    [{ ...base, tipo: 'completar', por: 'carla' }, 'completado', 'completado'],
  ];
  const tipos: TipoComando[] = [];
  for (const [c, estado, accion] of casos) {
    tipos.push(c.tipo);
    const d = await g.ejecutar(c);
    assert.equal(d.clase, 'aplicado');
    if (d.clase !== 'aplicado') return;
    assert.equal(d.pedido.id, 'P-0042');
    assert.equal(d.pedido.estado, estado);
    assert.deepEqual(d.pedido.aplicados, [{ requestId: 'r1', huella: huellaDe(c) }]);
    assert.equal(d.pedido.tipo, c.tipo === 'ingresar' ? 'proveedor' : 'nda');
    assert.equal(d.hecho.accion, accion);
    assert.equal(d.hecho.a, estado);
    assert.equal(d.hecho.de, null);
    assert.equal(d.hecho.en, '2026-12-02T10:00:00.000Z');
    assert.deepEqual(d.hecho.actor, c.tipo === 'ingresar' ? { clase: 'modulo', modulo: 'gestor' }
      : c.tipo === 'asignar_ruta' ? { clase: 'modulo', modulo: 'triage' } : { clase: 'usuario', id: 'carla' });
    if (d.pedido.estado === 'en_triage') assert.equal('responsable' in d.pedido, false);
    else assert.equal(d.pedido.responsable, c.tipo === 'asignar_ruta' || c.tipo === 'escalar' ? null : 'carla');
    if (c.tipo === 'pedir_datos') assert.deepEqual(d.pedido.falta, ['plazo']);
  }
  assert.equal(new Set(tipos).size, 8);
});

test('cola devuelve la lista fija de cada ruta, sin responsable', async () => {
  const esperado: Readonly<Record<Ruta, readonly string[]>> = {
    plantilla: ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008'],
    redaccion: ['P-0002', 'P-0004'],
    revision_especializada: ['P-0003', 'P-0010'],
  };
  for (const [ruta, ids] of Object.entries(esperado) as [Ruta, readonly string[]][]) {
    const c = await g.cola(ruta);
    assert.deepEqual(c.map((p) => p.id), ids);
    for (const p of c) assert.deepEqual([p.estado, 'responsable' in p && p.responsable], [ESTADO_DE[ruta], null]);
  }
});

test('ficha devuelve la ficha con ese id o undefined', async () => {
  assert.deepEqual(await g.ficha(FICHAS.en_redaccion.id), FICHAS.en_redaccion);
  assert.equal(await g.ficha('P-9999'), undefined);
});

test('leerDesde(null) da los hechos del gestor de ejemplo y otro cursor da vacío', async () => {
  const r = await g.leerDesde(null);
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.deepEqual(r.hechos.map((h) => h.id), ['gestor:1', 'gestor:2', 'gestor:3', 'gestor:4']);
  assert.equal(r.cursor, 'gestor:4');
  assert.deepEqual(r.hechos, HECHOS_EJEMPLO.filter((h) => h.origen === 'gestor'));
  assert.deepEqual(await g.leerDesde('gestor:2'), { clase: 'ok', hechos: [], cursor: 'gestor:2' });
});

test('el repositorio mock sube con el input, rechaza vacío y lee datos fijos', async () => {
  const repo = crearRepositorioMock(() => '2026-12-02T10:00:00.000Z');
  const contenido = new TextEncoder().encode('hola');
  const s = await repo.subirVersion({ requestId: 'r1', pedidoId: 'P-0042', por: 'julia', contenido });
  assert.equal(s.clase, 'subida');
  if (s.clase !== 'subida') return;
  assert.deepEqual(s.version, {
    pedidoId: 'P-0042', version: 1, sha256: 'b221d9dbb083a7f33428d7c2a3c3198ae925614d70210e28716ccaa7cd4ddb79', bytes: 4,
    subidoPor: 'julia', en: '2026-12-02T10:00:00.000Z', link: 'interno:documentos/P-0042/v1',
  });
  assert.deepEqual(await repo.subirVersion({ requestId: 'r2', pedidoId: 'P-0042', por: 'julia', contenido: new Uint8Array() }), { clase: 'error', error: 'contenido_vacio' });
  const v = await repo.vigente('P-0007');
  assert.equal(v?.version, 1);
  assert.equal(v?.link, 'interno:documentos/P-0007/v1');
  assert.deepEqual(await repo.historial('P-0007'), [v]);
  assert.equal((await repo.contenido('P-0007', 1))?.length, v?.bytes);
  assert.equal(await repo.contenido('P-0007', 2), undefined);
});
