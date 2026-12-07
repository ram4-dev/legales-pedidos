import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HECHOS_EJEMPLO } from '../../src/contrato/index.ts';
import type { Cursor, FuenteHechos, Hecho, HechoGestor, HechoIntake } from '../../src/contrato/index.ts';
import { claveDeHecho, compararHechos, leerNuevos, unaALaVez } from '../../src/lectura/index.ts';
import type { Cursores, Fuentes, Leidos } from '../../src/lectura/index.ts';
import { fuenteFicticia, fuentesFicticias } from '../ayudas/fuente.ts';

const deIntake = HECHOS_EJEMPLO.filter((h): h is HechoIntake => h.origen === 'intake');
const deGestor = HECHOS_EJEMPLO.filter((h): h is HechoGestor => h.origen === 'gestor');

function unHecho(origen: 'intake' | 'gestor'): Hecho {
  const h = HECHOS_EJEMPLO.find((x) => x.origen === origen);
  assert.ok(h !== undefined);
  return h;
}

test('CA-N1: leerNuevos lee los orígenes pedidos desde null, devuelve los hechos por origen y los cursores nuevos', async () => {
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  const orden: string[] = [];
  const espiar = <H extends Hecho>(nombre: string, fuente: FuenteHechos<H>): FuenteHechos<H> => ({
    leerDesde: (desde) => { orden.push(nombre); return fuente.leerDesde(desde); },
  });
  const r = await leerNuevos({ gestor: espiar('gestor', f.gestor), intake: espiar('intake', f.intake) }, ['intake', 'gestor'], { intake: null, gestor: null });
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.deepEqual(orden, ['intake', 'gestor']);
  assert.deepEqual(r.hechos.intake, deIntake);
  assert.deepEqual(r.hechos.gestor, deGestor);
  assert.equal(r.hechos.intake.length, 5);
  assert.equal(r.hechos.gestor.length, 4);
  assert.deepEqual(r.cursores, { intake: 'intake:5', gestor: 'gestor:4' });
  assert.deepEqual(f.intake.llamadas, [null]);
  assert.deepEqual(f.gestor.llamadas, [null]);
  assert.deepEqual(f.permisos.llamadas, []);
  const alReves: string[] = [];
  const g = fuentesFicticias(HECHOS_EJEMPLO);
  await leerNuevos({ gestor: espiar('gestor', g.gestor), intake: espiar('intake', g.intake) }, ['gestor', 'intake'], { intake: null, gestor: null });
  alReves.push(...orden.slice(2));
  assert.deepEqual(alReves, ['gestor', 'intake']);
});

test('CA-N1: sin novedades devuelve el cursor recibido y con null y sin hechos deja null', async () => {
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  const sinNovedades = await leerNuevos(f, ['intake', 'gestor', 'permisos'], { intake: 'intake:5', gestor: 'gestor:4', permisos: 'permisos:2' });
  assert.deepEqual(sinNovedades, {
    clase: 'ok', hechos: { intake: [], gestor: [], permisos: [] }, cursores: { intake: 'intake:5', gestor: 'gestor:4', permisos: 'permisos:2' },
  });
  const parcial = await leerNuevos(f, ['intake'], { intake: 'intake:3' });
  assert.equal(parcial.clase, 'ok');
  if (parcial.clase === 'ok') {
    assert.deepEqual(parcial.hechos.intake.map((h) => h.id), ['intake:4', 'intake:5']);
    assert.deepEqual(parcial.cursores, { intake: 'intake:5' });
  }
  const vacia = await leerNuevos(fuentesFicticias(), ['intake', 'gestor', 'permisos'], { intake: null, gestor: null, permisos: null });
  assert.deepEqual(vacia, {
    clase: 'ok', hechos: { intake: [], gestor: [], permisos: [] }, cursores: { intake: null, gestor: null, permisos: null },
  });
});

test('CA-N1: Fuentes, Cursores y Leidos exigen exactamente los orígenes pedidos (typecheck)', () => {
  const intake = fuenteFicticia<HechoIntake>('intake');
  const gestor = fuenteFicticia<HechoGestor>('gestor');
  const bien: Leidos<'intake'> = { intake: [] };
  // @ts-expect-error Leidos<'intake'> no tiene la clave gestor
  const demas: Leidos<'intake'> = { intake: [], gestor: [] };
  // @ts-expect-error Fuentes<'intake' | 'gestor'> exige la fuente gestor
  const faltaGestor: Fuentes<'intake' | 'gestor'> = { intake };
  const completas: Fuentes<'intake' | 'gestor'> = { intake, gestor };
  // @ts-expect-error Cursores<'intake'> no tiene la clave gestor
  const cursoresDemas: Cursores<'intake'> = { intake: null, gestor: null };
  const cursoresBien: Cursores<'intake'> = { intake: 'intake:1' };
  assert.deepEqual([bien, demas, faltaGestor, completas, cursoresDemas, cursoresBien].length, 6);
});

test('CA-N2: claveDeHecho usa el id, salvo en el Gestor, que usa pedidoId y requestId', () => {
  const [i1] = deIntake;
  const [g1, g2] = deGestor;
  const p1 = HECHOS_EJEMPLO.find((h) => h.origen === 'permisos');
  assert.ok(i1 !== undefined && g1 !== undefined && g2 !== undefined && p1 !== undefined);
  assert.equal(claveDeHecho(i1), 'intake:1');
  assert.equal(claveDeHecho(p1), 'permisos:1');
  assert.equal(claveDeHecho(g1), 'gestor|P-0004|intake:5');
  assert.notEqual(claveDeHecho(g1), claveDeHecho(g2));
  const reemitido: HechoGestor = { ...g1, id: 'gestor:99' };
  assert.equal(claveDeHecho(reemitido), claveDeHecho(g1));
  assert.notEqual(claveDeHecho({ ...g1, pedidoId: 'P-0005' }), claveDeHecho(g1));
  assert.notEqual(claveDeHecho({ ...g1, requestId: 'otro' }), claveDeHecho(g1));
});

test('CA-N2: compararHechos ordena por instante, origen y número, no por texto', () => {
  const en = '2026-12-01T09:00:00.000Z';
  assert.ok(compararHechos({ en, id: 'intake:10' }, { en, id: 'intake:9' }) > 0);
  assert.ok(compararHechos({ en, id: 'intake:9' }, { en, id: 'intake:10' }) < 0);
  assert.equal(compararHechos({ en, id: 'intake:3' }, { en, id: 'intake:3' }), 0);
  // mismo instante con otro desfase horario: se compara el instante, no el texto
  const mismoInstante = '2026-12-01T06:00:00.000-03:00';
  assert.equal(compararHechos({ en, id: 'intake:1' }, { en: mismoInstante, id: 'intake:1' }), 0);
  assert.ok(compararHechos({ en, id: 'intake:2' }, { en: mismoInstante, id: 'intake:1' }) > 0);
  assert.ok(compararHechos({ en: '2026-12-01T08:59:59.000Z', id: 'permisos:9' }, { en: mismoInstante, id: 'intake:1' }) < 0);
  assert.ok(compararHechos({ en: '2026-12-01T10:00:00.000+02:00', id: 'permisos:9' }, { en, id: 'intake:1' }) < 0);
  // mismo instante, orígenes distintos: intake, gestor, permisos, aunque el número sea mayor
  assert.ok(compararHechos({ en, id: 'intake:50' }, { en, id: 'gestor:1' }) < 0);
  assert.ok(compararHechos({ en, id: 'gestor:50' }, { en, id: 'permisos:1' }) < 0);
  assert.ok(compararHechos({ en, id: 'permisos:1' }, { en, id: 'intake:50' }) > 0);
  const ids: Cursor[] = ['permisos:1', 'intake:10', 'gestor:2', 'intake:9', 'gestor:10'];
  const ordenados = ids.map((id) => ({ en, id })).sort(compararHechos).map((x) => x.id);
  assert.deepEqual(ordenados, ['intake:9', 'intake:10', 'gestor:2', 'gestor:10', 'permisos:1']);
});

test('CA-N3: leerNuevos devuelve cursor_invalido con el origen, también con un cursor de otro origen, y no devuelve hechos', async () => {
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  const deOtroOrigen = await leerNuevos(f, ['intake', 'gestor'], { intake: 'gestor:1', gestor: null });
  assert.deepEqual(deOtroOrigen, { clase: 'cursor_invalido', origen: 'intake' });
  assert.deepEqual(f.gestor.llamadas, [], 'no lee los demás orígenes');
  const posterior = await leerNuevos(f, ['intake', 'gestor'], { intake: 'intake:6', gestor: null });
  assert.deepEqual(posterior, { clase: 'cursor_invalido', origen: 'intake' });
  const malFormado = await leerNuevos(f, ['intake', 'gestor'], { intake: 'intake:05', gestor: null });
  assert.deepEqual(malFormado, { clase: 'cursor_invalido', origen: 'intake' });
  const enElSegundo = await leerNuevos(f, ['intake', 'gestor'], { intake: 'intake:5', gestor: 'gestor:9' });
  assert.deepEqual(enElSegundo, { clase: 'cursor_invalido', origen: 'gestor' });
});

test('CA-N4: leerNuevos rechaza hechos de otro origen, con id ajeno, con fecha inválida o con acción desconocida, sin devolver el hecho', async () => {
  const intake = unHecho('intake') as HechoIntake;
  const gestor = unHecho('gestor') as HechoGestor;
  const rotos: readonly (readonly [string, unknown])[] = [
    ['otro origen', { ...intake, origen: 'gestor' }],
    ['id de otro origen', { ...intake, id: 'gestor:1' }],
    ['id sin número', { ...intake, id: 'intake:uno' }],
    ['id cero', { ...intake, id: 'intake:0' }],
    ['id que no es texto', { ...intake, id: 7 }],
    ['fecha inválida', { ...intake, en: 'TRAMPA_FECHA' }],
    ['fecha que no es texto', { ...intake, en: 20261201 }],
    ['acción desconocida', { ...intake, accion: 'TRAMPA_ACCION' }],
    ['acción heredada', { ...intake, accion: 'constructor' }],
    ['acción de otro origen', { ...intake, accion: 'tomado' }],
  ];
  for (const [nombre, roto] of rotos) {
    const f = fuentesFicticias();
    f.intake.agregar(intake, roto as HechoIntake);
    f.gestor.agregar(gestor);
    const r = await leerNuevos(f, ['intake', 'gestor'], { intake: null, gestor: null });
    assert.deepEqual(r, { clase: 'hecho_invalido', origen: 'intake' }, nombre);
    assert.doesNotMatch(JSON.stringify(r), /TRAMPA|P-0004/, nombre);
  }
  const deGestorRoto = [
    { ...gestor, accion: 'proto' }, { ...gestor, accion: '__proto__' }, { ...gestor, accion: 'acceso_permitido' },
    { ...gestor, en: 'TRAMPA_FECHA' }, { ...gestor, origen: 'intake' },
  ];
  for (const roto of deGestorRoto) {
    const f = fuentesFicticias(HECHOS_EJEMPLO);
    f.gestor.agregar(roto as HechoGestor);
    const r = await leerNuevos(f, ['intake', 'gestor', 'permisos'], { intake: null, gestor: null, permisos: null });
    assert.deepEqual(r, { clase: 'hecho_invalido', origen: 'gestor' });
  }
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  f.permisos.agregar({ id: 'TRAMPA_ID', origen: 'permisos', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0004', usuario: null, accion: 'acceso_permitido' });
  assert.deepEqual(await leerNuevos(f, ['permisos'], { permisos: null }), { clase: 'hecho_invalido', origen: 'permisos' });
  const validos = await leerNuevos(fuentesFicticias(HECHOS_EJEMPLO), ['intake', 'gestor', 'permisos'], { intake: null, gestor: null, permisos: null });
  assert.equal(validos.clase, 'ok');
});

test('CA-N5: unaALaVez devuelve la misma promesa mientras hay una en curso y vuelve a ejecutar después, incluso tras un rechazo', async () => {
  let ejecuciones = 0;
  let terminar: (v: number) => void = () => undefined;
  let fallar = false;
  const f = (): Promise<number> => {
    ejecuciones += 1;
    if (fallar) return Promise.reject(new Error('x'));
    return new Promise<number>((resolver) => { terminar = resolver; });
  };
  const g = unaALaVez(f);
  const a = g();
  const b = g();
  assert.equal(a, b);
  assert.equal(ejecuciones, 1);
  terminar(7);
  assert.equal(await a, 7);
  const c = g();
  assert.notEqual(c, a);
  assert.equal(ejecuciones, 2);
  terminar(8);
  assert.equal(await c, 8);
  fallar = true;
  const d = g();
  const e = g();
  assert.equal(d, e);
  await assert.rejects(d, /x/);
  assert.equal(ejecuciones, 3);
  fallar = false;
  const h = g();
  assert.equal(ejecuciones, 4);
  terminar(9);
  assert.equal(await h, 9);
});

test('CA-N5: leerNuevos propaga el rechazo de la fuente', async () => {
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  f.gestor.falla = new Error('se cayó la fuente');
  await assert.rejects(leerNuevos(f, ['intake', 'gestor'], { intake: null, gestor: null }), (e: unknown) => e === f.gestor.falla);
  f.gestor.falla = null;
  const r = await leerNuevos(f, ['intake', 'gestor'], { intake: null, gestor: null });
  assert.equal(r.clase, 'ok');
});

test('CA-U26: leerNuevos acepta hechos de permisos con accion listado', async () => {
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  f.permisos.agregar({ id: 'permisos:9', origen: 'permisos', en: '2026-12-01T09:30:00.000Z', usuario: 'carla', accion: 'listado', cantidad: 2 });
  const r = await leerNuevos(f, ['permisos'], { permisos: null });
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.deepEqual(r.hechos.permisos.at(-1), { id: 'permisos:9', origen: 'permisos', en: '2026-12-01T09:30:00.000Z', usuario: 'carla', accion: 'listado', cantidad: 2 });
});
