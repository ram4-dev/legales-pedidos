import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUTAS, camposVisibles, usuarioPorId } from '../../src/contrato/index.ts';
import type { ComandoGestor, Decision, FuenteHechos, HechoIntake, PedidoGestor } from '../../src/contrato/index.ts';
import { crearGestor } from '../../src/gestor/gestor.ts';
import { huellaDocumento } from '../../src/gestor/documentos.ts';
import type { GestorDePedidos } from '../../src/gestor/gestor.ts';
import { creado, derivado, fuenteEnMemoria, fuenteFija, fuenteQueIgnoraCursor, gestorCon, relojFijo } from './ayudas.ts';

const texto = (s: string): Uint8Array => new TextEncoder().encode(s);
const tomar = (pedidoId: string, por: string, requestId = `t-${pedidoId}-${por}`): ComandoGestor => ({ tipo: 'tomar', requestId, pedidoId, por });
const escalar = (pedidoId: string, por: string, requestId = `e-${pedidoId}-${por}`): ComandoGestor => ({ tipo: 'escalar', requestId, pedidoId, por });
const ids = (ps: readonly PedidoGestor[]): string[] => ps.map((p) => p.id);

// P-0001 nda (plantilla), P-0002 proveedor (redacción), P-0003 revisión de documento (revisión especializada)
async function conTres(): Promise<ReturnType<typeof gestorCon>> {
  const x = gestorCon(
    creado('P-0001', 'nda'), derivado('P-0001', 'nda'),
    creado('P-0002', 'proveedor', 'ana.torres@empresa.test'), derivado('P-0002', 'proveedor'),
    creado('P-0003', 'revision_documento', 'martin.ruiz@empresa.test'), derivado('P-0003', 'revision_documento'),
  );
  await x.g.sincronizar();
  return x;
}

async function instantanea(g: GestorDePedidos, id: string): Promise<unknown> {
  return structuredClone({
    hechos: await g.leerDesde(null),
    colas: await Promise.all(RUTAS.map((r) => g.cola(r))),
    ficha: await g.ficha(id),
    historial: await g.documentos.historial(id),
  });
}

test('CA-T4: sincronizar pone cada pedido derivado en la cola de su ruta y publica ingresado y ruta_asignada', async () => {
  const { g } = await conTres();
  assert.deepEqual(ids(await g.cola('plantilla')), ['P-0001']);
  assert.deepEqual(ids(await g.cola('redaccion')), ['P-0002']);
  assert.deepEqual(ids(await g.cola('revision_especializada')), ['P-0003']);
  const r = await g.leerDesde(null);
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.deepEqual(r.hechos.map((h) => [h.id, h.accion, h.pedidoId]), [
    ['gestor:1', 'ingresado', 'P-0001'], ['gestor:2', 'ruta_asignada', 'P-0001'],
    ['gestor:3', 'ingresado', 'P-0002'], ['gestor:4', 'ruta_asignada', 'P-0002'],
    ['gestor:5', 'ingresado', 'P-0003'], ['gestor:6', 'ruta_asignada', 'P-0003'],
  ]);
  assert.equal(r.cursor, 'gestor:6');
  assert.deepEqual(r.hechos[1]?.actor, { clase: 'modulo', modulo: 'triage' });
  assert.equal(r.hechos[1]?.de, 'en_triage');
  assert.equal(r.hechos[1]?.a, 'en_plantilla');
});

test('CA-T5: un segundo sincronizar sin novedades no cambia nada', async () => {
  const { g } = await conTres();
  const antes = await instantanea(g, 'P-0001');
  const r = await g.sincronizar();
  assert.deepEqual(r, { clase: 'ok', cursor: 'intake:6', rechazados: [] });
  assert.deepEqual(await instantanea(g, 'P-0001'), antes);
});

test('CA-T5: una fuente que ignora el cursor y repite hechos da el mismo resultado', async () => {
  const normal = fuenteEnMemoria([creado('P-0001', 'nda'), derivado('P-0001', 'nda'), creado('P-0002', 'proveedor'), derivado('P-0002', 'proveedor')]);
  const lectura = await normal.leerDesde(null);
  assert.equal(lectura.clase, 'ok');
  if (lectura.clase !== 'ok') return;
  const g = crearGestor({ intake: fuenteQueIgnoraCursor(lectura.hechos), ahora: relojFijo() });
  const ref = crearGestor({ intake: normal, ahora: relojFijo() });
  await ref.sincronizar();
  assert.deepEqual(await g.sincronizar(), { clase: 'ok', cursor: 'intake:4', rechazados: [] });
  await g.sincronizar();
  assert.deepEqual(await g.leerDesde(null), await ref.leerDesde(null));
  assert.deepEqual(await g.cola('plantilla'), await ref.cola('plantilla'));
  assert.deepEqual(await g.ficha('P-0001'), await ref.ficha('P-0001'));
});

test('CA-T5: hechos repetidos dentro de la misma tanda no hacen retroceder el cursor ni la ficha', async () => {
  const normal = fuenteEnMemoria([creado('P-0001', 'nda'), { pedidoId: 'P-0001', accion: 'pedido_incompleto', faltan: ['plazo'] }]);
  const lectura = await normal.leerDesde(null);
  assert.equal(lectura.clase, 'ok');
  if (lectura.clase !== 'ok') return;
  const [uno, dos] = lectura.hechos;
  assert.ok(uno !== undefined && dos !== undefined);
  const g = crearGestor({ intake: fuenteFija({ clase: 'ok', hechos: [uno, dos, uno], cursor: dos.id }), ahora: relojFijo() });
  assert.deepEqual(await g.sincronizar(), { clase: 'ok', cursor: 'intake:2', rechazados: [] });
  assert.deepEqual(await g.ficha('P-0001'), { id: 'P-0001', estado: 'incompleto', responsable: null, falta: ['plazo'], solicitantes: ['laura.gomez@empresa.test'] });
});

test('CA-T5: un Gestor nuevo sobre el mismo Intake reconstruye las mismas colas', async () => {
  const { g, fuente } = await conTres();
  const otro = crearGestor({ intake: fuente, ahora: relojFijo() });
  await otro.sincronizar();
  for (const r of RUTAS) assert.deepEqual(ids(await otro.cola(r)), ids(await g.cola(r)));
  assert.deepEqual((await otro.leerDesde(null)), await g.leerDesde(null));
  assert.deepEqual(await otro.ficha('P-0002'), await g.ficha('P-0002'));
});

test('CA-T6: un pedido incompleto no entra a ninguna cola hasta que se deriva', async () => {
  const { g, fuente } = gestorCon(creado('P-0001', 'nda'), { pedidoId: 'P-0001', accion: 'pedido_incompleto', faltan: ['plazo'] });
  await g.sincronizar();
  for (const r of RUTAS) assert.deepEqual(await g.cola(r), []);
  assert.deepEqual(await g.leerDesde(null), { clase: 'ok', hechos: [], cursor: null });
  fuente.agregar({ pedidoId: 'P-0001', accion: 'datos_completados', motivo: 'hilo', completados: ['plazo'] }, derivado('P-0001', 'nda'));
  await g.sincronizar();
  assert.deepEqual(ids(await g.cola('plantilla')), ['P-0001']);
});

test('CA-T7: cursor_invalido del Intake devuelve error y no cambia nada', async () => {
  const real = fuenteEnMemoria([creado('P-0001', 'nda'), derivado('P-0001', 'nda')]);
  let roto = false;
  const intake: FuenteHechos<HechoIntake> = { leerDesde: (d) => (roto ? fuenteFija({ clase: 'cursor_invalido' }).leerDesde(d) : real.leerDesde(d)) };
  const g = crearGestor({ intake, ahora: relojFijo() });
  await g.sincronizar();
  real.agregar(creado('P-0002', 'nda'), derivado('P-0002', 'nda'));
  roto = true;
  const antes = await instantanea(g, 'P-0001');
  assert.deepEqual(await g.sincronizar(), { clase: 'error', error: 'cursor_invalido' });
  assert.deepEqual(await instantanea(g, 'P-0001'), antes);
  assert.equal(await g.ficha('P-0002'), undefined);
  roto = false;
  assert.deepEqual(await g.sincronizar(), { clase: 'ok', cursor: 'intake:4', rechazados: [] });
});

test('CA-T7: si leerDesde rechaza, sincronizar rechaza sin cambiar nada', async () => {
  const g = crearGestor({ intake: fuenteFija(new Error('base caída')), ahora: relojFijo() });
  await assert.rejects(g.sincronizar(), /base caída/);
  assert.deepEqual(await g.leerDesde(null), { clase: 'ok', hechos: [], cursor: null });
  for (const r of RUTAS) assert.deepEqual(await g.cola(r), []);
});

test('CA-T8: un asignar_ruta rechazado queda en rechazados y el cursor avanza', async () => {
  const { g, fuente } = await conTres();
  fuente.agregar(derivado('P-0001', 'nda'));   // P-0001 ya tiene ruta: ingresar da ya_estaba, asignar_ruta no vale
  const r = await g.sincronizar();
  assert.deepEqual(r, { clase: 'ok', cursor: 'intake:7', rechazados: [{ hecho: 'intake:7', error: 'transicion_invalida' }] });
  const h = await g.leerDesde(null);
  assert.equal(h.clase === 'ok' && h.hechos.length, 6);
  assert.deepEqual(await g.sincronizar(), { clase: 'ok', cursor: 'intake:7', rechazados: [] });
});

test('CA-T9: carla toma un pedido de la cola de plantilla y queda como responsable', async () => {
  const { g } = await conTres();
  const d = await g.ejecutar(tomar('P-0001', 'carla'));
  assert.equal(d.clase, 'aplicado');
  assert.deepEqual(await g.cola('plantilla'), []);
  assert.equal((await g.ficha('P-0001'))?.responsable, 'carla');
  const h = await g.leerDesde('gestor:6');
  assert.equal(h.clase === 'ok' && h.hechos[0]?.accion, 'tomado');
  assert.deepEqual(h.clase === 'ok' && h.hechos[0]?.actor, { clase: 'usuario', id: 'carla' });
});

test('CA-T9: dos tomar a la vez sobre el mismo pedido dan un aplicado y un ya_tomado', async () => {
  const { g } = await conTres();
  const [a, b] = await Promise.all([g.ejecutar(tomar('P-0001', 'carla')), g.ejecutar(tomar('P-0001', 'pablo'))]);
  assert.equal(a.clase, 'aplicado');
  assert.deepEqual(b, { clase: 'error', error: 'ya_tomado', responsable: 'carla' });
  assert.equal((await g.ficha('P-0001'))?.responsable, 'carla');
});

test('CA-T10: otra tarea, no Legales y usuario desconocido no toman pedidos', async () => {
  const { g } = await conTres();
  assert.deepEqual(await g.ejecutar(tomar('P-0001', 'julia')), { clase: 'error', error: 'otra_tarea', tarea: 'redaccion', ruta: 'plantilla' });
  assert.deepEqual(await g.ejecutar(tomar('P-0001', 'beto')), { clase: 'error', error: 'no_es_de_legales' });
  assert.deepEqual(await g.ejecutar(tomar('P-0001', 'laura')), { clase: 'error', error: 'no_es_de_legales' });
  assert.deepEqual(await g.ejecutar(tomar('P-0001', 'fantasma')), { clase: 'error', error: 'usuario_desconocido' });
  assert.deepEqual(ids(await g.cola('plantilla')), ['P-0001']);
  assert.equal((await g.ficha('P-0001'))?.responsable, null);
});

test('CA-T11: las transiciones inválidas devuelven el error del contrato sin rechazar y sin cambiar nada', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  await g.ejecutar({ tipo: 'pedir_datos', requestId: 'pd1', pedidoId: 'P-0001', por: 'carla', faltan: ['plazo'] });
  const filas: readonly (readonly [string, ComandoGestor, Decision])[] = [
    ['pedido inexistente', tomar('P-9999', 'carla'), { clase: 'error', error: 'pedido_inexistente' }],
    ['completar un pedido en cola que nadie tomó', { tipo: 'completar', requestId: 'x1', pedidoId: 'P-0002', por: 'julia' }, { clase: 'error', error: 'transicion_invalida', estado: 'en_redaccion', comando: 'completar' }],
    ['tomar uno que ya tomó otra persona', tomar('P-0001', 'pablo'), { clase: 'error', error: 'ya_tomado', responsable: 'carla' }],
    ['tomar uno de otra tarea', tomar('P-0003', 'julia'), { clase: 'error', error: 'otra_tarea', tarea: 'redaccion', ruta: 'revision_especializada' }],
    ['usuario desconocido', tomar('P-0003', 'fantasma'), { clase: 'error', error: 'usuario_desconocido' }],
    ['marcar listo sin ser el responsable', { tipo: 'marcar_listo', requestId: 'x6', pedidoId: 'P-0001', por: 'pablo' }, { clase: 'error', error: 'no_es_responsable' }],
    ['escalar sin ser responsable', escalar('P-0001', 'pablo'), { clase: 'error', error: 'no_es_responsable' }],
    ['marcar listo con faltantes', { tipo: 'marcar_listo', requestId: 'x2', pedidoId: 'P-0001', por: 'carla' }, { clase: 'error', error: 'faltan_datos', falta: ['plazo'] }],
    ['asignar ruta a uno ya asignado', { tipo: 'asignar_ruta', requestId: 'x3', pedidoId: 'P-0001', ruta: 'redaccion' }, { clase: 'error', error: 'transicion_invalida', estado: 'en_plantilla', comando: 'asignar_ruta' }],
    ['escalar en redacción', escalar('P-0002', 'julia'), { clase: 'error', error: 'transicion_invalida', estado: 'en_redaccion', comando: 'escalar' }],
    ['pedir datos sin ser responsable', { tipo: 'pedir_datos', requestId: 'x4', pedidoId: 'P-0001', por: 'pablo', faltan: [] }, { clase: 'error', error: 'no_es_responsable' }],
    ['subir versión sin ser el responsable', { tipo: 'subir_version', requestId: 'x5', pedidoId: 'P-0001', por: 'pablo', sha256: 'a', bytes: 1 }, { clase: 'error', error: 'no_es_responsable' }],
  ];
  for (const [nombre, c, esperado] of filas) {
    const antes = await instantanea(g, 'P-0001');
    let d: Decision | undefined;
    await assert.doesNotReject(async () => { d = await g.ejecutar(c); }, nombre);
    assert.deepEqual(d, esperado, nombre);
    assert.deepEqual(await instantanea(g, 'P-0001'), antes, nombre);
  }
});

test('CA-T12: julia trabaja un pedido de redacción de punta a punta', async () => {
  const { g } = await conTres();
  const paso = async (c: ComandoGestor, estado: string, responsable: string | null, falta: readonly string[]): Promise<void> => {
    assert.equal((await g.ejecutar(c)).clase, 'aplicado', JSON.stringify(c));
    const f = await g.ficha('P-0002');
    assert.deepEqual([f?.estado, f?.responsable, f?.falta], [estado, responsable, falta], JSON.stringify(c));
  };
  await paso(tomar('P-0002', 'julia'), 'en_redaccion', 'julia', []);
  await paso({ tipo: 'pedir_datos', requestId: 'j1', pedidoId: 'P-0002', por: 'julia', faltan: ['contraparte'] }, 'en_redaccion', 'julia', ['contraparte']);
  await paso({ tipo: 'pedir_datos', requestId: 'j2', pedidoId: 'P-0002', por: 'julia', faltan: [] }, 'en_redaccion', 'julia', []);
  const sub = await g.subirDocumento({ requestId: 'j3', pedidoId: 'P-0002', por: 'julia', contenido: texto('borrador') });
  assert.equal(sub.clase, 'aplicado');
  const fSub = await g.ficha('P-0002');
  assert.deepEqual([fSub?.estado, fSub?.responsable, fSub?.falta], ['en_redaccion', 'julia', []]);
  await paso({ tipo: 'marcar_listo', requestId: 'j4', pedidoId: 'P-0002', por: 'julia' }, 'listo_para_entrega', 'julia', []);
  await paso({ tipo: 'completar', requestId: 'j5', pedidoId: 'P-0002', por: 'julia' }, 'completado', 'julia', []);
  for (const r of RUTAS) assert.equal(ids(await g.cola(r)).includes('P-0002'), false);
  assert.deepEqual(await g.ficha('P-0002'), {
    id: 'P-0002', estado: 'completado', responsable: 'julia', falta: [], solicitantes: ['ana.torres@empresa.test'],
  });
  const h = await g.leerDesde(null);
  assert.deepEqual(h.clase === 'ok' && h.hechos.filter((x) => x.pedidoId === 'P-0002').map((x) => x.accion), [
    'ingresado', 'ruta_asignada', 'tomado', 'datos_pedidos', 'datos_pedidos', 'version_subida', 'listo', 'completado',
  ]);
});

test('CA-T13: escalar pasa el pedido a la cola de revisión especializada y tomas lo puede tomar', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  assert.equal((await g.ejecutar(escalar('P-0001', 'carla'))).clase, 'aplicado');
  assert.deepEqual(await g.cola('plantilla'), []);
  assert.deepEqual(ids(await g.cola('revision_especializada')), ['P-0001', 'P-0003']);
  assert.equal((await g.ficha('P-0001'))?.responsable, null);
  assert.deepEqual(await g.ejecutar({ tipo: 'pedir_datos', requestId: 'pd-carla', pedidoId: 'P-0001', por: 'carla', faltan: ['plazo'] }), { clase: 'error', error: 'no_es_responsable' });
  assert.equal((await g.ejecutar(tomar('P-0001', 'carla', 'otra'))).clase, 'error');
  assert.equal((await g.ejecutar(tomar('P-0001', 'tomas'))).clase, 'aplicado');
  assert.equal((await g.ficha('P-0001'))?.estado, 'en_revision_especializada');
  assert.equal((await g.ficha('P-0001'))?.responsable, 'tomas');
});

test('CA-T14: repetir un comando da repetido y reusar el requestId con otros datos da request_id_reusado', async () => {
  const { g } = await conTres();
  assert.equal((await g.ejecutar(tomar('P-0001', 'carla', 'r1'))).clase, 'aplicado');
  const antes = await g.leerDesde(null);
  const d = await g.ejecutar(tomar('P-0001', 'carla', 'r1'));
  assert.equal(d.clase === 'sin_cambio' && d.motivo, 'repetido');
  assert.deepEqual(await g.ejecutar(tomar('P-0001', 'pablo', 'r1')), { clase: 'error', error: 'request_id_reusado' });
  assert.deepEqual(await g.leerDesde(null), antes);
});

test('CA-T15: la cola sale por orden de ingreso y solo con pedidos sin responsable', async () => {
  const { g } = gestorCon(
    creado('P-0010', 'nda'), derivado('P-0010', 'nda'), creado('P-0002', 'nda'), derivado('P-0002', 'nda'), creado('P-0007', 'nda'), derivado('P-0007', 'nda'),
  );
  await g.sincronizar();
  assert.deepEqual(ids(await g.cola('plantilla')), ['P-0010', 'P-0002', 'P-0007']);
  await g.ejecutar(tomar('P-0002', 'carla'));
  assert.deepEqual(ids(await g.cola('plantilla')), ['P-0010', 'P-0007']);
});

test('CA-T16: subir otra versión reemplaza la vigente, deja historial y solo hay links internos', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  assert.equal((await g.subirDocumento({ requestId: 'd1', pedidoId: 'P-0001', por: 'carla', contenido: texto('uno') })).clase, 'aplicado');
  assert.equal((await g.subirDocumento({ requestId: 'd2', pedidoId: 'P-0001', por: 'carla', contenido: texto('dos dos') })).clase, 'aplicado');
  const vigente = await g.documentos.vigente('P-0001');
  assert.equal(vigente?.version, 2);
  assert.deepEqual({ sha256: vigente?.sha256, bytes: vigente?.bytes }, huellaDocumento(texto('dos dos')));
  const hist = await g.documentos.historial('P-0001');
  assert.deepEqual(hist.map((v) => v.version), [1, 2]);
  for (const v of hist) assert.match(v.link, /^interno:documentos\/P-0001\/v[0-9]+$/);
  assert.deepEqual(await g.documentos.contenido('P-0001', 1), texto('uno'));
  const h = await g.leerDesde('gestor:7');
  assert.deepEqual(h.clase === 'ok' && h.hechos.map((x) => x.accion), ['version_subida', 'version_subida']);
});

test('CA-T17: subirDocumento rechazado no deja versiones ni hechos', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const antes = await instantanea(g, 'P-0001');
  assert.deepEqual(await g.subirDocumento({ requestId: 'd1', pedidoId: 'P-0001', por: 'pablo', contenido: texto('x') }), { clase: 'error', error: 'no_es_responsable' });
  assert.deepEqual(await g.subirDocumento({ requestId: 'd2', pedidoId: 'P-9999', por: 'carla', contenido: texto('x') }), { clase: 'error', error: 'pedido_inexistente' });
  assert.deepEqual(await g.subirDocumento({ requestId: 'd3', pedidoId: 'P-0001', por: 'beto', contenido: texto('x') }), { clase: 'error', error: 'no_es_de_legales' });
  assert.deepEqual(await g.subirDocumento({ requestId: 'd4', pedidoId: 'P-0001', por: 'carla', contenido: new Uint8Array(0) }), { clase: 'error', error: 'contenido_vacio' });
  assert.deepEqual(await g.documentos.historial('P-9999'), []);
  assert.deepEqual(await instantanea(g, 'P-0001'), antes);
  // pedido en cola (nadie lo tomó) y pedido completado: sin versión ni hecho
  const enCola = await instantanea(g, 'P-0002');
  assert.deepEqual(await g.subirDocumento({ requestId: 'd5', pedidoId: 'P-0002', por: 'julia', contenido: texto('x') }), { clase: 'error', error: 'no_es_responsable' });
  assert.deepEqual(await instantanea(g, 'P-0002'), enCola);
  for (const c of [tomar('P-0003', 'tomas'), { tipo: 'marcar_listo', requestId: 'k2', pedidoId: 'P-0003', por: 'tomas' }, { tipo: 'completar', requestId: 'k3', pedidoId: 'P-0003', por: 'tomas' }] as const) {
    assert.equal((await g.ejecutar(c)).clase, 'aplicado');
  }
  const completado = await instantanea(g, 'P-0003');
  const rc = await g.subirDocumento({ requestId: 'd6', pedidoId: 'P-0003', por: 'tomas', contenido: texto('x') });
  assert.deepEqual(rc, { clase: 'error', error: 'transicion_invalida', estado: 'completado', comando: 'subir_version' });
  assert.deepEqual(await instantanea(g, 'P-0003'), completado);
  assert.equal(await g.documentos.vigente('P-0003'), undefined);
  assert.deepEqual(await g.documentos.historial('P-0003'), []);
});

test('CA-T17: subirDocumento repetido da repetido y con otro contenido da request_id_reusado', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const p = { requestId: 'd1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') };
  assert.equal((await g.subirDocumento(p)).clase, 'aplicado');
  const antes = await instantanea(g, 'P-0001');
  const r = await g.subirDocumento({ ...p, contenido: texto('abc') });
  assert.equal(r.clase === 'sin_cambio' && r.motivo, 'repetido');
  assert.deepEqual(await g.subirDocumento({ ...p, contenido: texto('otro') }), { clase: 'error', error: 'request_id_reusado' });
  assert.deepEqual(await instantanea(g, 'P-0001'), antes);
  assert.equal((await g.documentos.historial('P-0001')).length, 1);
});

test('CA-T18: ejecutar subir_version sin documento coincidente da sin_documento, y a quien no es responsable no_es_responsable', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const antes = await instantanea(g, 'P-0001');
  const { sha256, bytes } = huellaDocumento(texto('abc'));
  const c: ComandoGestor = { tipo: 'subir_version', requestId: 's1', pedidoId: 'P-0001', por: 'carla', sha256, bytes };
  assert.deepEqual(await g.ejecutar(c), { clase: 'error', error: 'sin_documento' });
  assert.deepEqual(await g.ejecutar({ ...c, por: 'pablo', requestId: 's2' }), { clase: 'error', error: 'no_es_responsable' });
  assert.deepEqual(await instantanea(g, 'P-0001'), antes);
  await g.subirDocumento({ requestId: 'd1', pedidoId: 'P-0001', por: 'carla', contenido: texto('otro contenido') });
  assert.deepEqual(await g.ejecutar({ ...c, requestId: 's3' }), { clase: 'error', error: 'sin_documento' });
});

test('CA-T18: ejecutar subir_version con otro requestId sobre una versión ya registrada da sin_documento', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  await g.subirDocumento({ requestId: 'd1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') });
  const antes = await instantanea(g, 'P-0001');
  const { sha256, bytes } = huellaDocumento(texto('abc'));
  const c: ComandoGestor = { tipo: 'subir_version', requestId: 'nuevo', pedidoId: 'P-0001', por: 'carla', sha256, bytes };
  assert.deepEqual(await g.ejecutar(c), { clase: 'error', error: 'sin_documento' });
  assert.deepEqual(await instantanea(g, 'P-0001'), antes);
  const r = await g.ejecutar({ ...c, requestId: 'd1' });
  assert.equal(r.clase === 'sin_cambio' && r.motivo, 'repetido');
});

test('CA-T18: subirDocumento reintentado después de que otro requestId registró esa versión da repetido, no sin_documento', async () => {
  const { fuente } = gestorCon(creado('P-0001', 'nda'), derivado('P-0001', 'nda'));
  let llamadas = 0;
  let falla = false;
  const reloj = relojFijo();
  const g2 = crearGestor({ intake: fuente, ahora: () => { if (falla && ++llamadas === 3) throw new Error('reloj'); return reloj(); } });
  await g2.sincronizar();
  await g2.ejecutar(tomar('P-0001', 'carla'));
  const p = { requestId: 'r1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') };
  falla = true;
  await assert.rejects(g2.subirDocumento(p), /reloj/);
  falla = false;
  assert.equal((await g2.documentos.historial('P-0001')).length, 1);
  const { sha256, bytes } = huellaDocumento(texto('abc'));
  assert.equal((await g2.ejecutar({ tipo: 'subir_version', requestId: 'otro', pedidoId: 'P-0001', por: 'carla', sha256, bytes })).clase, 'aplicado');
  const r = await g2.subirDocumento(p);
  assert.equal(r.clase === 'sin_cambio' && r.motivo, 'repetido');
  assert.equal(r.clase === 'sin_cambio' && r.pedido.estado, 'en_plantilla');
  assert.equal(r.clase === 'sin_cambio' && r.pedido.aplicados.some((a) => a.requestId === 'r1'), false);   // el pedido guardado, no el del ensayo
  const h = await g2.leerDesde(null);
  assert.equal(h.clase === 'ok' && h.hechos.filter((x) => x.accion === 'version_subida').length, 1);
});

test('CA-T18: el reintento de una versión ya registrada da repetido aunque después se haya subido otra', async () => {
  const { fuente } = gestorCon(creado('P-0001', 'nda'), derivado('P-0001', 'nda'));
  let llamadas = 0;
  let falla = false;
  const reloj = relojFijo();
  const g = crearGestor({ intake: fuente, ahora: () => { if (falla && ++llamadas === 3) throw new Error('reloj'); return reloj(); } });
  await g.sincronizar();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const r1 = { requestId: 'r1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') };
  falla = true;
  await assert.rejects(g.subirDocumento(r1), /reloj/);
  falla = false;
  const { sha256, bytes } = huellaDocumento(texto('abc'));
  assert.equal((await g.ejecutar({ tipo: 'subir_version', requestId: 'otro', pedidoId: 'P-0001', por: 'carla', sha256, bytes })).clase, 'aplicado');
  assert.equal((await g.subirDocumento({ requestId: 'r2', pedidoId: 'P-0001', por: 'carla', contenido: texto('def') })).clase, 'aplicado');
  const r = await g.subirDocumento(r1);
  assert.equal(r.clase === 'sin_cambio' && r.motivo, 'repetido');
  const h = await g.leerDesde(null);
  assert.equal(h.clase === 'ok' && h.hechos.filter((x) => x.accion === 'version_subida').length, 2);
});

test('CA-T18: el contenido guardado sin hecho se arregla reintentando subirDocumento con el mismo requestId', async () => {
  const { fuente } = gestorCon(creado('P-0001', 'nda'), derivado('P-0001', 'nda'));
  let llamadas = 0;
  let falla = false;
  const reloj = relojFijo();
  const g = crearGestor({ intake: fuente, ahora: () => { if (falla && ++llamadas === 3) throw new Error('reloj'); return reloj(); } });
  await g.sincronizar();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const p = { requestId: 'r1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') };
  falla = true;
  await assert.rejects(g.subirDocumento(p), /reloj/);
  falla = false;
  assert.equal((await g.documentos.historial('P-0001')).length, 1);
  assert.equal((await g.subirDocumento(p)).clase, 'aplicado');
  const h = await g.leerDesde(null);
  assert.equal(h.clase === 'ok' && h.hechos.filter((x) => x.accion === 'version_subida').length, 1);
  assert.equal((await g.documentos.historial('P-0001')).length, 1);
});

test('CA-T20: documentos solo expone vigente, historial y contenido (typecheck y ejecución)', async () => {
  const { g } = await conTres();
  // @ts-expect-error el Gestor no expone la escritura de documentos
  const escribir = g.documentos.subirVersion;
  assert.equal(escribir, undefined);
  assert.equal('subirVersion' in g.documentos, false);
  assert.deepEqual(Object.keys(g.documentos).sort(), ['contenido', 'historial', 'vigente']);
});

test('CA-T21: la ficha de un pedido en el Intake dice recibido o incompleto, y un ID desconocido da undefined', async () => {
  const { g } = gestorCon(
    creado('P-0001', 'nda'), creado('P-0002', 'proveedor', 'ana.torres@empresa.test'),
    { pedidoId: 'P-0002', accion: 'pedido_incompleto', faltan: ['plazo', 'contraparte'] },
  );
  await g.sincronizar();
  assert.deepEqual(await g.ficha('P-0001'), { id: 'P-0001', estado: 'recibido', responsable: null, falta: [], solicitantes: ['laura.gomez@empresa.test'] });
  assert.deepEqual(await g.ficha('P-0002'), {
    id: 'P-0002', estado: 'incompleto', responsable: null, falta: ['contraparte', 'plazo'], solicitantes: ['ana.torres@empresa.test'],
  });
  assert.equal(await g.ficha('P-9999'), undefined);
});

test('CA-T22: la ficha de un pedido derivado suma solicitantes después de derivar y devuelve copias', async () => {
  const { g, fuente } = gestorCon(creado('P-0001', 'nda'), derivado('P-0001', 'nda'));
  await g.sincronizar();
  fuente.agregar(
    { pedidoId: 'P-0001', accion: 'solicitante_agregado', solicitante: 'PABLO.MEDINA@empresa.test', motivo: 'hilo', confianza: 1 },
    { pedidoId: 'P-0001', accion: 'solicitante_agregado', solicitante: 'pablo.medina@empresa.test', motivo: 'hilo', confianza: 1 },
  );
  await g.sincronizar();
  const f = await g.ficha('P-0001');
  assert.deepEqual(f, {
    id: 'P-0001', estado: 'en_plantilla', responsable: null, falta: [], solicitantes: ['laura.gomez@empresa.test', 'PABLO.MEDINA@empresa.test'],
  });
  (f?.solicitantes as string[]).push('intruso@empresa.test');
  (f?.falta as string[]).push('plazo');
  assert.deepEqual((await g.ficha('P-0001'))?.solicitantes, ['laura.gomez@empresa.test', 'PABLO.MEDINA@empresa.test']);
  assert.deepEqual((await g.ficha('P-0001'))?.falta, []);
});

test('CA-T23: leer la ficha no sincroniza', async () => {
  const { g, fuente } = gestorCon(creado('P-0001', 'nda'));
  assert.equal(await g.ficha('P-0001'), undefined);
  await g.sincronizar();
  assert.equal((await g.ficha('P-0001'))?.estado, 'recibido');
  fuente.agregar(derivado('P-0001', 'nda'));
  assert.equal((await g.ficha('P-0001'))?.estado, 'recibido');
  assert.deepEqual(await g.cola('plantilla'), []);
  await g.sincronizar();
  assert.equal((await g.ficha('P-0001'))?.estado, 'en_plantilla');
});

test('CA-T24: camposVisibles del contrato sobre la ficha da lo que ve cada rol', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const ficha = await g.ficha('P-0001');
  const ve = (id: string): readonly string[] => camposVisibles(usuarioPorId(id), ficha);
  assert.deepEqual(ve('laura'), ['estado', 'responsable', 'falta']);
  assert.deepEqual(ve('beto'), []);
  assert.deepEqual(ve('ana'), []);
  assert.deepEqual(ve('carla'), ['estado', 'responsable', 'falta', 'contenido', 'adjuntos']);
  assert.deepEqual(ve('pablo'), ['estado', 'responsable', 'falta']);
  assert.deepEqual(camposVisibles(usuarioPorId('laura'), await g.ficha('P-9999')), []);
});

test('CA-T25: leerDesde del Gestor tiene la semántica de cursor del contrato', async () => {
  const { g } = await conTres();
  const todo = await g.leerDesde(null);
  assert.equal(todo.clase === 'ok' && todo.hechos.length, 6);
  assert.deepEqual(await g.leerDesde('gestor:6'), { clase: 'ok', hechos: [], cursor: 'gestor:6' });
  const parcial = await g.leerDesde('gestor:4');
  assert.equal(parcial.clase === 'ok' && parcial.hechos.map((h) => h.id).join(), 'gestor:5,gestor:6');
  assert.equal(parcial.clase === 'ok' && parcial.cursor, 'gestor:6');
  for (const malo of ['gestor:7', 'gestor:0', 'intake:1', 'basura', 'gestor:01']) {
    assert.deepEqual(await g.leerDesde(malo), { clase: 'cursor_invalido' }, malo);
  }
  const vacio = gestorCon().g;
  assert.deepEqual(await vacio.leerDesde(null), { clase: 'ok', hechos: [], cursor: null });
  assert.deepEqual(await vacio.leerDesde('gestor:1'), { clase: 'cursor_invalido' });
});

test('CA-T25: los hechos y los pedidos de cola están congelados', async () => {
  const { g } = await conTres();
  const todo = await g.leerDesde(null);
  if (todo.clase !== 'ok') return assert.fail('cursor inválido');
  for (const h of todo.hechos) assert.ok(Object.isFrozen(h), h.id);
  const [p] = await g.cola('plantilla');
  assert.ok(p !== undefined && Object.isFrozen(p) && Object.isFrozen(p.aplicados) && Object.isFrozen(p.aplicados[0]));
  assert.throws(() => { (p as { falta: unknown }).falta = []; }, TypeError);
});

test('CA-T27: subirDocumento y escalar en paralelo se aplican en orden', async () => {
  const { g } = await conTres();
  await g.ejecutar(tomar('P-0001', 'carla'));
  const [a, b] = await Promise.all([
    g.subirDocumento({ requestId: 'd1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') }),
    g.ejecutar(escalar('P-0001', 'carla')),
  ]);
  assert.equal(a.clase, 'aplicado');
  assert.equal(b.clase, 'aplicado');
  const h = await g.leerDesde('gestor:7');
  assert.deepEqual(h.clase === 'ok' && h.hechos.map((x) => x.accion), ['version_subida', 'escalado']);
});

test('CA-T27: una operación que rechaza no traba las siguientes', async () => {
  const intake = fuenteFija(new Error('base caída'));
  const g = crearGestor({ intake, ahora: relojFijo() });
  const { g: otro } = await conTres();
  await assert.rejects(g.sincronizar(), /base caída/);
  assert.deepEqual(await g.ejecutar(tomar('P-0001', 'carla')), { clase: 'error', error: 'pedido_inexistente' });
  const [s, t] = await Promise.allSettled([g.sincronizar(), g.ejecutar(tomar('P-0001', 'carla', 'otro'))]);
  assert.equal(s.status, 'rejected');
  assert.equal(t.status, 'fulfilled');
  assert.equal((await otro.ejecutar(tomar('P-0001', 'carla'))).clase, 'aplicado');
});
