import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUTAS } from '../../src/contrato/index.ts';
import type { Hecho, HechoIntake } from '../../src/contrato/index.ts';
import { crearMetricas, resumir } from '../../src/metricas/index.ts';
import type { Indicadores, Metricas } from '../../src/metricas/index.ts';
import { agregarHecho, fuentesFicticias } from '../ayudas/fuente.ts';
import { conRepetidos, enMin, escenaMetricas, numerar } from '../ayudas/escena.ts';
import type { HechoSinId } from '../ayudas/escena.ts';

const MIN = 60_000;
const resumen = (n: number, medianaMin: number, p90Min: number) => ({ n, medianaMs: medianaMin * MIN, p90Ms: p90Min * MIN });

// Los indicadores de la escena de métricas (04, CA-N13 a CA-N19), con los tiempos escritos en minutos.
const ESPERADOS: Indicadores = {
  completadosPorPersonaSemana: [
    { semana: '2026-11-30', usuario: 'carla', completados: 1 },
    { semana: '2026-12-07', usuario: 'carla', completados: 2 },
    { semana: '2026-12-07', usuario: 'julia', completados: 1 },
    { semana: '2026-12-07', usuario: 'pablo', completados: 2 },
    { semana: '2026-12-07', usuario: 'tomas', completados: 2 },
    { semana: '2026-12-14', usuario: 'julia', completados: 1 },
  ],
  cicloPorRuta: { plantilla: resumen(4, 150, 240), redaccion: resumen(2, 500, 600), revision_especializada: resumen(2, 200, 300) },
  colaPorRuta: { plantilla: resumen(5, 20, 40), redaccion: resumen(2, 60, 90), revision_especializada: resumen(2, 50, 60) },
  resueltosPorPlantilla: { numerador: 4, denominador: 8, porcentaje: 50 },
  incompletosAlIngresar: { numerador: 3, denominador: 10, porcentaje: 30 },
  duplicadosDetectados: 2,
  escalamientos: { numerador: 1, denominador: 5, porcentaje: 20 },
  accesosDenegados: { numerador: 2, denominador: 8, porcentaje: 25 },
};

const SIN_MUESTRAS = { n: 0, medianaMs: null, p90Ms: null };
const SIN_DATOS = { numerador: 0, denominador: 0, porcentaje: null };
const VACIOS: Indicadores = {
  completadosPorPersonaSemana: [],
  cicloPorRuta: { plantilla: SIN_MUESTRAS, redaccion: SIN_MUESTRAS, revision_especializada: SIN_MUESTRAS },
  colaPorRuta: { plantilla: SIN_MUESTRAS, redaccion: SIN_MUESTRAS, revision_especializada: SIN_MUESTRAS },
  resueltosPorPlantilla: SIN_DATOS,
  incompletosAlIngresar: SIN_DATOS,
  duplicadosDetectados: 0,
  escalamientos: SIN_DATOS,
  accesosDenegados: SIN_DATOS,
};

async function calculadas(hechos: readonly Hecho[]): Promise<Metricas> {
  const m = crearMetricas(fuentesFicticias(hechos));
  await m.sincronizar();
  return m;
}

test('CA-N1: métricas lee los tres orígenes, desde null y luego desde su cursor', async () => {
  const f = fuentesFicticias(escenaMetricas);
  const m = crearMetricas(f);
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 81 });
  assert.deepEqual([f.intake.llamadas, f.gestor.llamadas, f.permisos.llamadas], [[null], [null], [null]]);
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual([f.intake.llamadas.at(-1), f.gestor.llamadas.at(-1), f.permisos.llamadas.at(-1)], ['intake:26', 'gestor:47', 'permisos:8']);
  agregarHecho(f, { id: 'permisos:9', origen: 'permisos', en: enMin(600), pedidoId: 'P-0101', usuario: 'ana', accion: 'acceso_denegado' });
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.deepEqual(m.calcular().accesosDenegados, { numerador: 3, denominador: 9, porcentaje: 3 * 100 / 9 });
  const vacia = fuentesFicticias();
  const mv = crearMetricas(vacia);
  assert.deepEqual(await mv.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(await mv.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual([vacia.intake.llamadas, vacia.gestor.llamadas, vacia.permisos.llamadas], [[null, null], [null, null], [null, null]]);
});

test('CA-N2: métricas: una tanda, tandas de a uno y repetir sincronizar dan los mismos indicadores', async () => {
  const tanda = (await calculadas(escenaMetricas)).calcular();
  assert.deepEqual(tanda, ESPERADOS);
  const f = fuentesFicticias();
  const m = crearMetricas(f);
  for (const h of escenaMetricas) {
    agregarHecho(f, h);
    await m.sincronizar();
  }
  assert.deepEqual(m.calcular(), tanda);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(m.calcular(), tanda);
  // el Gestor y el Intake mezclados, un hecho por vez: primero los del Gestor, después los del Intake
  const g = fuentesFicticias();
  const n = crearMetricas(g);
  for (const h of [...escenaMetricas.filter((x) => x.origen === 'gestor'), ...escenaMetricas.filter((x) => x.origen !== 'gestor')]) {
    agregarHecho(g, h);
    await n.sincronizar();
  }
  assert.deepEqual(n.calcular(), tanda);
});

test('CA-N2: métricas: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no se cuenta de nuevo', async () => {
  const f = fuentesFicticias(conRepetidos(escenaMetricas));
  const m = crearMetricas(f);
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 81 });
  assert.deepEqual(m.calcular(), ESPERADOS);
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(m.calcular(), ESPERADOS);
});

const nuevoDeIntake: HechoIntake = { id: 'intake:27', origen: 'intake', en: enMin(700), pedidoId: 'P-0101', accion: 'posible_duplicado', candidato: 'P-0102', confianza: 0.9 };

test('CA-N3: métricas: cursor_invalido no confirma nada, ni de los otros orígenes', async () => {
  const f = fuentesFicticias(escenaMetricas);
  const m = crearMetricas(f);
  await m.sincronizar();
  f.gestor.vaciar();
  f.intake.agregar(nuevoDeIntake);
  assert.deepEqual(await m.sincronizar(), { clase: 'cursor_invalido', origen: 'gestor' });
  assert.deepEqual(m.calcular(), ESPERADOS);
  assert.deepEqual(await m.sincronizar(), { clase: 'cursor_invalido', origen: 'gestor' });
  assert.deepEqual(f.intake.llamadas.slice(-2), ['intake:26', 'intake:26'], 'el cursor del Intake no avanzó');
  assert.equal(m.calcular().duplicadosDetectados, 2);
  const g = fuentesFicticias(escenaMetricas);
  const n = crearMetricas(g);
  await n.sincronizar();
  g.permisos.vaciar();
  assert.deepEqual(await n.sincronizar(), { clase: 'cursor_invalido', origen: 'permisos' });
});

test('CA-N4: métricas: hecho_invalido no confirma nada', async () => {
  for (const origen of ['intake', 'gestor', 'permisos'] as const) {
    const f = fuentesFicticias(escenaMetricas);
    const m = crearMetricas(f);
    await m.sincronizar();
    if (origen === 'intake') {
      f.intake.agregar(nuevoDeIntake, { ...nuevoDeIntake, id: 'intake:28', en: 'TRAMPA_FECHA' });
    } else if (origen === 'gestor') {
      const g = escenaMetricas.find((h) => h.id === 'gestor:47');
      assert.ok(g !== undefined && g.origen === 'gestor');
      f.gestor.agregar({ ...g, id: 'gestor:48', requestId: 'otro', accion: 'TRAMPA_ACCION' as unknown as 'listo' });
    } else {
      f.permisos.agregar({ id: 'TRAMPA_ID', origen: 'permisos', en: enMin(700), pedidoId: 'P-0101', usuario: null, accion: 'acceso_denegado' });
    }
    const r = await m.sincronizar();
    assert.deepEqual(r, { clase: 'hecho_invalido', origen });
    assert.doesNotMatch(JSON.stringify(r), /TRAMPA/);
    assert.deepEqual(m.calcular(), ESPERADOS);
    assert.deepEqual(await m.sincronizar(), { clase: 'hecho_invalido', origen });
    assert.deepEqual(m.calcular(), ESPERADOS);
  }
});

test('CA-N5: métricas: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto', async () => {
  const f = fuentesFicticias(escenaMetricas);
  const m = crearMetricas(f);
  const a = m.sincronizar();
  const b = m.sincronizar();
  assert.equal(a, b);
  assert.deepEqual(await a, { clase: 'ok', nuevos: 81 });
  assert.deepEqual([f.intake.llamadas, f.gestor.llamadas, f.permisos.llamadas], [[null], [null], [null]]);
  f.intake.agregar(nuevoDeIntake);
  f.gestor.falla = new Error('x');
  await assert.rejects(m.sincronizar(), /x/);
  assert.deepEqual(m.calcular(), ESPERADOS);
  f.gestor.falla = null;
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.equal(m.calcular().duplicadosDetectados, 3);
});

test('CA-N13: cicloPorRuta da n, mediana y p90 por ruta final', async () => {
  const { cicloPorRuta } = (await calculadas(escenaMetricas)).calcular();
  assert.deepEqual(cicloPorRuta, {
    plantilla: { n: 4, medianaMs: 150 * 60_000, p90Ms: 240 * 60_000 },
    redaccion: { n: 2, medianaMs: 500 * 60_000, p90Ms: 600 * 60_000 },
    revision_especializada: { n: 2, medianaMs: 200 * 60_000, p90Ms: 300 * 60_000 },
  });
  assert.deepEqual(Object.keys(cicloPorRuta), [...RUTAS]);
});

test('CA-N13: colaPorRuta mide hasta el primer tomado, cuenta las dos colas de un escalado y deja fuera las abiertas', async () => {
  const { colaPorRuta } = (await calculadas(escenaMetricas)).calcular();
  assert.deepEqual(colaPorRuta, {
    plantilla: { n: 5, medianaMs: 20 * 60_000, p90Ms: 40 * 60_000 },
    redaccion: { n: 2, medianaMs: 60 * 60_000, p90Ms: 90 * 60_000 },
    revision_especializada: { n: 2, medianaMs: 50 * 60_000, p90Ms: 60 * 60_000 },
  });
  assert.deepEqual(Object.keys(colaPorRuta), [...RUTAS]);
  // el segundo tomado de P-0103 y el pedido abierto P-0109 no suman: sin ellos el resultado es el mismo
  const sin = escenaMetricas.filter((h) => !(h.origen === 'gestor' && h.pedidoId === 'P-0103' && h.requestId === 'P-0103-tomado-2') && h.pedidoId !== 'P-0109');
  assert.equal(sin.length, escenaMetricas.length - 1 - escenaMetricas.filter((h) => h.pedidoId === 'P-0109').length, 'quitó el segundo tomado y P-0109');
  const sinCola = (await calculadas(numerar(sin))).calcular().colaPorRuta;
  assert.deepEqual(sinCola, colaPorRuta);
});

test('CA-N13: un completado sin ingresado o sin ruta no entra en el ciclo', async () => {
  const soloEsos = numerar(escenaMetricas.filter((h) => h.pedidoId === 'P-0110' || h.pedidoId === 'P-0111'));
  const sinRuta = (await calculadas(soloEsos)).calcular();
  for (const r of RUTAS) assert.deepEqual(sinRuta.cicloPorRuta[r], { n: 0, medianaMs: null, p90Ms: null }, r);
  assert.deepEqual(sinRuta.resueltosPorPlantilla, { numerador: 0, denominador: 0, porcentaje: null });
  // P-0112: ruta plantilla y completado, pero sin ingresado
  const p0112: readonly HechoSinId[] = [
    {
      origen: 'gestor', en: enMin(10), pedidoId: 'P-0112', requestId: 'P-0112-ruta_asignada-1',
      actor: { clase: 'modulo', modulo: 'triage' }, de: 'en_triage', a: 'en_plantilla', accion: 'ruta_asignada', ruta: 'plantilla',
    },
    {
      origen: 'gestor', en: enMin(90), pedidoId: 'P-0112', requestId: 'P-0112-completado-1',
      actor: { clase: 'usuario', id: 'carla' }, de: 'listo_para_entrega', a: 'completado', accion: 'completado',
    },
  ];
  const sinIngreso = (await calculadas(numerar([...soloEsos, ...p0112]))).calcular();
  assert.deepEqual(sinIngreso.cicloPorRuta.plantilla, { n: 0, medianaMs: null, p90Ms: null });
  assert.deepEqual(sinIngreso.resueltosPorPlantilla, { numerador: 1, denominador: 1, porcentaje: 100 });
});

test('CA-N14: resueltosPorPlantilla es 4 de 8 (50 %)', async () => {
  assert.deepEqual((await calculadas(escenaMetricas)).calcular().resueltosPorPlantilla, { numerador: 4, denominador: 8, porcentaje: 50 });
});

test('CA-N15: incompletosAlIngresar es 3 de 10 (30 %) y un pedido con dos avisos cuenta una vez', async () => {
  assert.equal(escenaMetricas.filter((h) => h.origen === 'intake' && h.accion === 'pedido_incompleto').length, 4);
  assert.deepEqual((await calculadas(escenaMetricas)).calcular().incompletosAlIngresar, { numerador: 3, denominador: 10, porcentaje: 30 });
});

test('CA-N16: duplicadosDetectados es 2 y no crece al releer', async () => {
  const m = await calculadas(escenaMetricas);
  assert.equal(m.calcular().duplicadosDetectados, 2);
  await m.sincronizar();
  await m.sincronizar();
  assert.equal(m.calcular().duplicadosDetectados, 2);
});

test('CA-N17: escalamientos es 1 de 5 (20 %)', async () => {
  assert.deepEqual((await calculadas(escenaMetricas)).calcular().escalamientos, { numerador: 1, denominador: 5, porcentaje: 20 });
});

test('CA-N18: accesosDenegados es 2 de 8 (25 %) y cuenta el acceso sin usuario', async () => {
  assert.deepEqual((await calculadas(escenaMetricas)).calcular().accesosDenegados, { numerador: 2, denominador: 8, porcentaje: 25 });
  const soloSinUsuario = await calculadas([{ id: 'permisos:1', origen: 'permisos', en: enMin(1), pedidoId: 'P-0101', usuario: null, accion: 'acceso_denegado' }]);
  assert.deepEqual(soloSinUsuario.calcular().accesosDenegados, { numerador: 1, denominador: 1, porcentaje: 100 });
});

test('CA-N19: completadosPorPersonaSemana agrupa por persona y semana UTC en orden', async () => {
  const filas = (await calculadas(escenaMetricas)).calcular().completadosPorPersonaSemana;
  assert.deepEqual(filas, [
    { semana: '2026-11-30', usuario: 'carla', completados: 1 },
    { semana: '2026-12-07', usuario: 'carla', completados: 2 },
    { semana: '2026-12-07', usuario: 'julia', completados: 1 },
    { semana: '2026-12-07', usuario: 'pablo', completados: 2 },
    { semana: '2026-12-07', usuario: 'tomas', completados: 2 },
    { semana: '2026-12-14', usuario: 'julia', completados: 1 },
  ]);
  // el domingo 2026-12-06 a las 23:59 UTC cae en la semana anterior y el lunes a las 00:00 en la nueva
  const borde: readonly HechoSinId[] = (['2026-12-06T23:59:59.999Z', '2026-12-07T00:00:00.000Z'] as const).map((en, k): HechoSinId => ({
    origen: 'gestor', en, pedidoId: `P-09${k}`, requestId: `c-${k}`, actor: { clase: 'usuario', id: 'ana' },
    de: 'listo_para_entrega', a: 'completado', accion: 'completado',
  }));
  assert.deepEqual((await calculadas(numerar(borde))).calcular().completadosPorPersonaSemana, [
    { semana: '2026-11-30', usuario: 'ana', completados: 1 },
    { semana: '2026-12-07', usuario: 'ana', completados: 1 },
  ]);
  // un completado hecho por un módulo no se cuenta por persona
  const porModulo: readonly HechoSinId[] = [{
    origen: 'gestor', en: enMin(5), pedidoId: 'P-0950', requestId: 'c', actor: { clase: 'modulo', modulo: 'gestor' },
    de: 'listo_para_entrega', a: 'completado', accion: 'completado',
  }];
  assert.deepEqual((await calculadas(numerar(porModulo))).calcular().completadosPorPersonaSemana, []);
});

test('CA-N20: sin hechos todos los indicadores quedan en null o cero', async () => {
  const recien = crearMetricas(fuentesFicticias());
  assert.deepEqual(recien.calcular(), VACIOS);
  await recien.sincronizar();
  assert.deepEqual(recien.calcular(), VACIOS);
  const c = recien.calcular();
  assert.deepEqual(c.completadosPorPersonaSemana, []);
  assert.equal(c.duplicadosDetectados, 0);
  for (const p of [c.resueltosPorPlantilla, c.incompletosAlIngresar, c.escalamientos, c.accesosDenegados]) {
    assert.deepEqual(p, { numerador: 0, denominador: 0, porcentaje: null });
  }
  for (const r of RUTAS) {
    assert.deepEqual(c.cicloPorRuta[r], { n: 0, medianaMs: null, p90Ms: null });
    assert.deepEqual(c.colaPorRuta[r], { n: 0, medianaMs: null, p90Ms: null });
  }
});

test('CA-N20: resumir calcula mediana y p90 con el rango más cercano y devuelve null sin muestras', () => {
  assert.deepEqual(resumir([1, 2, 3, 4]), { n: 4, medianaMs: 2.5, p90Ms: 4 });
  assert.deepEqual(resumir([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), { n: 10, medianaMs: 5.5, p90Ms: 9 });
  assert.deepEqual(resumir([7]), { n: 1, medianaMs: 7, p90Ms: 7 });
  assert.deepEqual(resumir([]), { n: 0, medianaMs: null, p90Ms: null });
  // se ordena por valor y no por texto: 25 es la mediana, no 100
  assert.deepEqual(resumir([100, 9, 25]), { n: 3, medianaMs: 25, p90Ms: 100 });
  const entrada = [3, 1, 2];
  resumir(entrada);
  assert.deepEqual(entrada, [3, 1, 2], 'no ordena el arreglo recibido');
});

test('CA-N21: calcular devuelve valores iguales en objetos distintos y solo sincronizar los cambia', async () => {
  const f = fuentesFicticias(escenaMetricas);
  const m = crearMetricas(f);
  await m.sincronizar();
  const a = m.calcular();
  const b = m.calcular();
  assert.deepEqual(a, b);
  assert.notEqual(a, b);
  assert.notEqual(a.cicloPorRuta, b.cicloPorRuta);
  assert.notEqual(a.cicloPorRuta.plantilla, b.cicloPorRuta.plantilla);
  assert.notEqual(a.completadosPorPersonaSemana, b.completadosPorPersonaSemana);
  assert.notEqual(a.accesosDenegados, b.accesosDenegados);
  // mutar el primero no cambia el segundo ni a las métricas
  (a.cicloPorRuta.plantilla as unknown as Record<string, unknown>)['n'] = 99;
  (a.accesosDenegados as unknown as Record<string, unknown>)['numerador'] = 99;
  (a.completadosPorPersonaSemana as unknown as unknown[]).length = 0;
  assert.deepEqual(b, ESPERADOS);
  assert.deepEqual(m.calcular(), ESPERADOS);
  // solo sincronizar cambia el resultado
  assert.deepEqual(m.calcular(), m.calcular());
  f.permisos.agregar({ id: 'permisos:9', origen: 'permisos', en: enMin(600), pedidoId: 'P-0101', usuario: 'ana', accion: 'acceso_denegado' });
  assert.deepEqual(m.calcular(), ESPERADOS);
  await m.sincronizar();
  assert.deepEqual(m.calcular().accesosDenegados, { numerador: 3, denominador: 9, porcentaje: 3 * 100 / 9 });
});

test('CA-U26: los listado no cuentan en accesosDenegados y releerlos no cambia nada', async () => {
  const listados: readonly Hecho[] = [9, 10, 11].map((n): Hecho => ({
    id: `permisos:${n}`, origen: 'permisos', en: enMin(600 + n), usuario: n === 11 ? null : 'carla', accion: 'listado', cantidad: n,
  }));
  const f = fuentesFicticias([...escenaMetricas, ...listados]);
  const m = crearMetricas(f);
  const r = await m.sincronizar();
  assert.equal(r.clase, 'ok');
  const antes = m.calcular();
  assert.deepEqual(antes.accesosDenegados, { numerador: 2, denominador: 8, porcentaje: 25 });
  assert.deepEqual(await m.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(m.calcular(), antes);
  assert.deepEqual(antes, ESPERADOS);
});
