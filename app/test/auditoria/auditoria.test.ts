import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Hecho, HechoGestor, HechoIntake } from '../../src/contrato/index.ts';
import { crearAuditoria } from '../../src/auditoria/index.ts';
import type { Auditoria, EntradaAuditoria } from '../../src/auditoria/index.ts';
import { agregarHecho, fuentesFicticias } from '../ayudas/fuente.ts';
import { conRepetidos, escenaMixta } from '../ayudas/escena.ts';

// El orden total de la escena de notificaciones (05 §6.2): intake:6 y permisos:3 empatan en `en` y desempata el origen.
const ORDEN = [
  'intake:1', 'intake:2', 'intake:3', 'intake:4', 'intake:5', 'gestor:1', 'gestor:2', 'gestor:3', 'gestor:4', 'permisos:1', 'permisos:2',
  'intake:6', 'permisos:3', 'gestor:5', 'gestor:6', 'intake:7', 'intake:8', 'gestor:7', 'gestor:8', 'gestor:9', 'gestor:10', 'gestor:11', 'gestor:12',
];
const ids = (xs: readonly EntradaAuditoria[]): string[] => xs.map((e) => e.id);

async function auditada(hechos: readonly Hecho[]): Promise<Auditoria> {
  const a = crearAuditoria(fuentesFicticias(hechos));
  await a.sincronizar();
  return a;
}

test('CA-N1: auditoría lee los tres orígenes, desde null y luego desde su cursor', async () => {
  const f = fuentesFicticias(escenaMixta);
  const a = crearAuditoria(f);
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 23 });
  assert.deepEqual([f.intake.llamadas, f.gestor.llamadas, f.permisos.llamadas], [[null], [null], [null]]);
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual([f.intake.llamadas.at(-1), f.gestor.llamadas.at(-1), f.permisos.llamadas.at(-1)], ['intake:8', 'gestor:12', 'permisos:3']);
  agregarHecho(f, { id: 'permisos:4', origen: 'permisos', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', usuario: 'ana', accion: 'acceso_permitido' });
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.equal(a.entradas().length, 24);
  const vacia = fuentesFicticias();
  const av = crearAuditoria(vacia);
  assert.deepEqual(await av.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(await av.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual([vacia.intake.llamadas, vacia.gestor.llamadas, vacia.permisos.llamadas], [[null, null], [null, null], [null, null]]);
  assert.deepEqual(av.entradas(), []);
});

test('CA-N2: auditoría: una tanda, tandas de a uno y repetir sincronizar dan las mismas entradas', async () => {
  const tanda = (await auditada(escenaMixta)).entradas();
  assert.deepEqual(ids(tanda), ORDEN);
  const f = fuentesFicticias();
  const a = crearAuditoria(f);
  for (const h of escenaMixta) {
    agregarHecho(f, h);
    await a.sincronizar();
  }
  assert.deepEqual(a.entradas(), tanda);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(a.entradas(), tanda);
});

test('CA-N2: auditoría: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no agrega otra entrada', async () => {
  const f = fuentesFicticias(conRepetidos(escenaMixta));
  const a = crearAuditoria(f);
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 23 });
  assert.deepEqual(ids(a.entradas()), ORDEN);
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 0 });
});

const nuevoDeIntake: HechoIntake = { id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['tipo'] };

test('CA-N3: auditoría: cursor_invalido no confirma nada, ni de los otros orígenes', async () => {
  const f = fuentesFicticias(escenaMixta);
  const a = crearAuditoria(f);
  await a.sincronizar();
  const antes = a.entradas();
  f.gestor.vaciar();
  f.intake.agregar(nuevoDeIntake);
  assert.deepEqual(await a.sincronizar(), { clase: 'cursor_invalido', origen: 'gestor' });
  assert.deepEqual(a.entradas(), antes);
  assert.deepEqual(await a.sincronizar(), { clase: 'cursor_invalido', origen: 'gestor' });
  assert.deepEqual(f.intake.llamadas.slice(-2), ['intake:8', 'intake:8'], 'el cursor del Intake no avanzó');
  assert.deepEqual(a.entradas(), antes);
  const g = fuentesFicticias(escenaMixta);
  const b = crearAuditoria(g);
  await b.sincronizar();
  g.permisos.vaciar();
  assert.deepEqual(await b.sincronizar(), { clase: 'cursor_invalido', origen: 'permisos' });
});

test('CA-N4: auditoría: hecho_invalido no confirma nada', async () => {
  for (const origen of ['intake', 'gestor', 'permisos'] as const) {
    const f = fuentesFicticias(escenaMixta);
    const a = crearAuditoria(f);
    await a.sincronizar();
    const antes = a.entradas();
    if (origen === 'intake') {
      f.intake.agregar(nuevoDeIntake, { ...nuevoDeIntake, id: 'intake:10', accion: 'TRAMPA_ACCION' } as unknown as HechoIntake);
    } else if (origen === 'gestor') {
      f.gestor.agregar({ ...(escenaMixta.find((h) => h.id === 'gestor:12') as HechoGestor), id: 'gestor:13', requestId: 'otro', en: 'TRAMPA_FECHA' });
    } else {
      f.permisos.agregar({ id: 'TRAMPA_ID', origen: 'permisos', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', usuario: null, accion: 'acceso_permitido' });
    }
    const r = await a.sincronizar();
    assert.deepEqual(r, { clase: 'hecho_invalido', origen });
    assert.doesNotMatch(JSON.stringify(r), /TRAMPA/);
    assert.deepEqual(a.entradas(), antes);
    assert.deepEqual(await a.sincronizar(), { clase: 'hecho_invalido', origen });
    assert.deepEqual(a.entradas(), antes);
  }
});

test('CA-N5: auditoría: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto', async () => {
  const f = fuentesFicticias(escenaMixta);
  const a = crearAuditoria(f);
  const p = a.sincronizar();
  const q = a.sincronizar();
  assert.equal(p, q);
  assert.deepEqual(await p, { clase: 'ok', nuevos: 23 });
  assert.deepEqual([f.intake.llamadas, f.gestor.llamadas, f.permisos.llamadas], [[null], [null], [null]]);
  const antes = a.entradas();
  f.intake.agregar(nuevoDeIntake);
  f.permisos.falla = new Error('x');
  await assert.rejects(a.sincronizar(), /x/);
  assert.deepEqual(a.entradas(), antes);
  f.permisos.falla = null;
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.equal(a.entradas().length, 24);
});

test('CA-N10: una entrada por hecho con id, origen, en, pedidoId, quien y accion, y de y a en el Gestor', async () => {
  const a = await auditada(escenaMixta);
  const entradas = a.entradas();
  assert.equal(entradas.length, 23);
  assert.equal(escenaMixta.length, 23);
  for (const h of escenaMixta) {
    const e = entradas.find((x) => x.id === h.id);
    assert.ok(e !== undefined, h.id);
    assert.equal(e.origen, h.origen);
    assert.equal(e.en, h.en);
    assert.equal(e.pedidoId, h.pedidoId);
    assert.equal(e.accion, h.accion);
    if (h.origen === 'gestor') {
      assert.deepEqual(Object.keys(e).sort(), ['a', 'accion', 'de', 'en', 'id', 'origen', 'pedidoId', 'quien']);
      assert.equal('de' in e && e.de, h.de);
      assert.equal('a' in e && e.a, h.a);
    } else {
      assert.deepEqual(Object.keys(e).sort(), ['accion', 'en', 'id', 'origen', 'pedidoId', 'quien']);
    }
  }
  const quien = (id: string) => entradas.find((e) => e.id === id)?.quien;
  assert.deepEqual(quien('gestor:1'), { clase: 'modulo', modulo: 'gestor' });
  assert.deepEqual(quien('gestor:2'), { clase: 'modulo', modulo: 'triage' });
  assert.deepEqual(quien('gestor:3'), { clase: 'usuario', id: 'carla' });
  assert.deepEqual(quien('permisos:1'), { clase: 'usuario', id: 'laura' });
  assert.deepEqual(quien('permisos:2'), { clase: 'usuario', id: 'beto' });
  assert.deepEqual(quien('permisos:3'), { clase: 'sin_identificar' });
  for (const e of entradas.filter((x) => x.origen === 'intake')) assert.deepEqual(e.quien, { clase: 'modulo', modulo: 'intake' });
  const g1 = entradas.find((e) => e.id === 'gestor:1');
  assert.ok(g1 !== undefined && g1.origen === 'gestor');
  assert.deepEqual([g1.de, g1.a], [null, 'en_triage']);
  const g3 = entradas.find((e) => e.id === 'gestor:3');
  assert.ok(g3 !== undefined && g3.origen === 'gestor');
  assert.deepEqual([g3.de, g3.a], ['en_plantilla', 'en_plantilla']);
});

test('CA-N10: las entradas no copian emails, requestId, faltan, candidato ni confianza', async () => {
  const hechos: Hecho[] = [
    ...escenaMixta,
    { id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', accion: 'posible_duplicado', candidato: 'P-0201', confianza: 0.8 },
    { id: 'intake:10', origen: 'intake', en: '2026-12-01T09:31:00.000Z', pedidoId: 'P-0004', accion: 'mensaje_asociado', canal: 'chat', solicitante: 'laura.gomez@empresa.test', motivo: 'hilo', confianza: 1 },
  ];
  const entradas = (await auditada(hechos)).entradas();
  assert.equal(entradas.length, 25);
  const prohibidas = ['solicitante', 'requestId', 'faltan', 'completados', 'candidato', 'confianza', 'canal', 'tipo', 'motivo', 'ruta', 'usuario', 'actor'];
  const claves = (x: unknown): string[] => (typeof x === 'object' && x !== null ? Object.entries(x).flatMap(([k, v]) => [k, ...claves(v)]) : []);
  for (const e of entradas) for (const k of claves(e)) assert.ok(!prohibidas.includes(k), `${e.id} tiene la clave ${k}`);
  const texto = JSON.stringify(entradas);
  assert.doesNotMatch(texto, /@/);
  // los requestId que no son un cursor del Intake no aparecen en ningún lado
  for (const h of hechos) {
    if (h.origen === 'gestor' && !h.requestId.startsWith('intake:')) assert.ok(!texto.includes(h.requestId), h.requestId);
  }
});

test('CA-N11: el orden es total y no depende del orden de llegada', async () => {
  const unaTanda = (await auditada(escenaMixta)).entradas();
  assert.deepEqual(ids(unaTanda), ORDEN);
  // Intake y permisos primero; el Gestor llega después en otra tanda
  const f = fuentesFicticias(escenaMixta.filter((h) => h.origen !== 'gestor'));
  const a = crearAuditoria(f);
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 11 });
  for (const h of escenaMixta) if (h.origen === 'gestor') f.gestor.agregar(h);
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 12 });
  assert.deepEqual(a.entradas(), unaTanda);
  // permisos al final, después de todo lo demás
  const g = fuentesFicticias(escenaMixta.filter((h) => h.origen !== 'permisos'));
  const b = crearAuditoria(g);
  await b.sincronizar();
  for (const h of escenaMixta) if (h.origen === 'permisos') g.permisos.agregar(h);
  await b.sincronizar();
  assert.deepEqual(b.entradas(), unaTanda);
});

test('CA-N11: entradas filtra por pedidoId exacto', async () => {
  const a = await auditada(escenaMixta);
  const de = (p: string) => ids(a.entradas({ pedidoId: p }));
  const esperado = (p: string) => ORDEN.filter((id) => escenaMixta.find((h) => h.id === id)?.pedidoId === p);
  assert.equal(de('P-0004').length, 14);
  assert.deepEqual(de('P-0004'), esperado('P-0004'));
  assert.deepEqual(de('P-0201'), ['permisos:3', 'intake:7', 'intake:8', 'gestor:7', 'gestor:8', 'gestor:9']);
  assert.deepEqual(de('P-0202'), ['gestor:10', 'gestor:11', 'gestor:12']);
  for (const malo of ['P-004', 'P-00', 'p-0004', 'P-0004 ', 'P-9999', '']) assert.deepEqual(de(malo), [], malo);
  assert.deepEqual(a.entradas(), a.entradas({}));
  assert.deepEqual(a.entradas(), a.entradas({ pedidoId: undefined }));
  assert.equal(a.entradas().length, 23);
});

test('CA-N12: la auditoría expone solo sincronizar y entradas, y no se le puede agregar nada', async () => {
  const a = await auditada(escenaMixta);
  assert.deepEqual(Object.keys(a).sort(), ['entradas', 'sincronizar']);
  assert.ok(Object.isFrozen(a));
  assert.throws(() => { (a as unknown as Record<string, unknown>)['borrar'] = () => undefined; }, TypeError);
  assert.throws(() => { (a as unknown as Record<string, unknown>)['entradas'] = () => []; }, TypeError);
  assert.deepEqual(Object.keys(a).sort(), ['entradas', 'sincronizar']);
  assert.equal(a.entradas().length, 23);
});

test('CA-N12: lo que devuelve entradas está congelado y las lecturas siguientes conservan todo', async () => {
  const f = fuentesFicticias(escenaMixta);
  const a = crearAuditoria(f);
  await a.sincronizar();
  const entradas = a.entradas();
  const copia = structuredClone(entradas);
  assert.ok(Object.isFrozen(entradas));
  assert.ok(entradas.every((e) => Object.isFrozen(e) && Object.isFrozen(e.quien)));
  assert.ok(Object.isFrozen(a.entradas({ pedidoId: 'P-0004' })));
  assert.throws(() => (entradas as unknown as unknown[]).push(1), TypeError);
  assert.throws(() => (entradas as unknown as unknown[]).pop(), TypeError);
  assert.throws(() => (entradas as unknown as unknown[]).splice(0, 1), TypeError);
  assert.throws(() => { (entradas[0] as unknown as Record<string, unknown>)['accion'] = 'x'; }, TypeError);
  assert.throws(() => { delete (entradas[0] as unknown as Record<string, unknown>)['en']; }, TypeError);
  assert.throws(() => { (entradas[0]?.quien as unknown as Record<string, unknown>)['modulo'] = 'x'; }, TypeError);
  assert.deepEqual(a.entradas(), copia);
  assert.notEqual(a.entradas(), entradas, 'cada llamada devuelve un array nuevo');
  f.permisos.agregar({ id: 'permisos:4', origen: 'permisos', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', usuario: 'ana', accion: 'acceso_permitido' });
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 1 });
  const despues = a.entradas();
  assert.equal(despues.length, 24);
  assert.deepEqual(despues.filter((e) => e.id !== 'permisos:4'), copia);
});

test('CA-N12: no hay operación para editar ni borrar entradas (typecheck)', async () => {
  const a = await auditada(escenaMixta);
  // Nunca se ejecuta: solo comprueba que el compilador rechaza editar, borrar o reasignar.
  function intentos(): void {
    // @ts-expect-error la auditoría no tiene borrar
    a.borrar('intake:1');
    // @ts-expect-error la auditoría no tiene editar
    a.editar('intake:1', {});
    // @ts-expect-error las entradas son de solo lectura
    a.entradas()[0].accion = 'x';
    // @ts-expect-error el array de entradas es de solo lectura
    a.entradas().push();
  }
  void intentos;
  assert.equal(typeof a.sincronizar, 'function');
});

test('CA-U26: un listado da una entrada con id, origen, en, quien, accion y cantidad, sin pedidoId, que el filtro por pedido excluye', async () => {
  const en = '2026-12-01T09:30:00.000Z';
  const a = await auditada([
    ...escenaMixta,
    { id: 'permisos:4', origen: 'permisos', en, usuario: 'carla', accion: 'listado', cantidad: 5 },
    { id: 'permisos:5', origen: 'permisos', en: '2026-12-01T09:31:00.000Z', usuario: null, accion: 'listado', cantidad: 0 },
  ]);
  const e4 = a.entradas().find((e) => e.id === 'permisos:4');
  const e5 = a.entradas().find((e) => e.id === 'permisos:5');
  assert.deepEqual(e4, { id: 'permisos:4', origen: 'permisos', en, quien: { clase: 'usuario', id: 'carla' }, accion: 'listado', cantidad: 5 });
  assert.deepEqual(e5, { id: 'permisos:5', origen: 'permisos', en: '2026-12-01T09:31:00.000Z', quien: { clase: 'sin_identificar' }, accion: 'listado', cantidad: 0 });
  assert.equal(e4 !== undefined && 'pedidoId' in e4, false);
  assert.ok(Object.isFrozen(e4));
  for (const p of ['P-0004', 'P-0201']) assert.ok(!ids(a.entradas({ pedidoId: p })).some((i) => i === 'permisos:4' || i === 'permisos:5'));
  assert.deepEqual(await a.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.equal(a.entradas().length, 25);
});
