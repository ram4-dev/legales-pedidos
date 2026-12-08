import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../../src/contract/index.ts';
import type { Event, IntakeEvent } from '../../src/contract/index.ts';
import { createMetrics, summarize } from '../../src/metrics/index.ts';
import type { Indicators, Metrics } from '../../src/metrics/index.ts';
import { addEvent, fictitiousSources } from '../helpers/source.ts';
import { withRepeated, atMin, metricsScene, number } from '../helpers/scene.ts';
import type { EventWithoutId } from '../helpers/scene.ts';

const MIN = 60_000;
const overview = (n: number, medianMin: number, p90Min: number) => ({ n, medianMs: medianMin * MIN, p90Ms: p90Min * MIN });

// Los indicadores de la escena de métricas (04, CA-N13 a CA-N19), con los tiempos escritos en minutos.
const EXPECTED: Indicators = {
  completedByPersonWeek: [
    { week: '2026-11-30', user: 'carla', completed: 1 },
    { week: '2026-12-07', user: 'carla', completed: 2 },
    { week: '2026-12-07', user: 'julia', completed: 1 },
    { week: '2026-12-07', user: 'pablo', completed: 2 },
    { week: '2026-12-07', user: 'tomas', completed: 2 },
    { week: '2026-12-14', user: 'julia', completed: 1 },
  ],
  cycleByTrack: { template: overview(4, 150, 240), drafting: overview(2, 500, 600), specialized_review: overview(2, 200, 300) },
  queueByTrack: { template: overview(5, 20, 40), drafting: overview(2, 60, 90), specialized_review: overview(2, 50, 60) },
  resolvedByTemplate: { numerator: 4, denominator: 8, percentage: 50 },
  incompleteAtEntry: { numerator: 3, denominator: 10, percentage: 30 },
  detectedDuplicates: 2,
  escalations: { numerator: 1, denominator: 5, percentage: 20 },
  deniedAccesses: { numerator: 2, denominator: 8, percentage: 25 },
};

const NO_SAMPLES = { n: 0, medianMs: null, p90Ms: null };
const NO_DATA = { numerator: 0, denominator: 0, percentage: null };
const EMPTY: Indicators = {
  completedByPersonWeek: [],
  cycleByTrack: { template: NO_SAMPLES, drafting: NO_SAMPLES, specialized_review: NO_SAMPLES },
  queueByTrack: { template: NO_SAMPLES, drafting: NO_SAMPLES, specialized_review: NO_SAMPLES },
  resolvedByTemplate: NO_DATA,
  incompleteAtEntry: NO_DATA,
  detectedDuplicates: 0,
  escalations: NO_DATA,
  deniedAccesses: NO_DATA,
};

async function computed(events: readonly Event[]): Promise<Metrics> {
  const m = createMetrics(fictitiousSources(events));
  await m.sync();
  return m;
}

test('CA-N1: métricas lee los tres orígenes, desde null y luego desde su cursor', async () => {
  const f = fictitiousSources(metricsScene);
  const m = createMetrics(f);
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 81 });
  assert.deepEqual([f.intake.calls, f.manager.calls, f.permissions.calls], [[null], [null], [null]]);
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual([f.intake.calls.at(-1), f.manager.calls.at(-1), f.permissions.calls.at(-1)], ['intake:26', 'manager:47', 'permissions:8']);
  addEvent(f, { id: 'permissions:9', source: 'permissions', at: atMin(600), requestId: 'P-0101', user: 'ana', action: 'access_denied' });
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 1 });
  assert.deepEqual(m.compute().deniedAccesses, { numerator: 3, denominator: 9, percentage: 3 * 100 / 9 });
  const empty = fictitiousSources();
  const mv = createMetrics(empty);
  assert.deepEqual(await mv.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await mv.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual([empty.intake.calls, empty.manager.calls, empty.permissions.calls], [[null, null], [null, null], [null, null]]);
});

test('CA-N2: métricas: una tanda, tandas de a uno y repetir sincronizar dan los mismos indicadores', async () => {
  const batch = (await computed(metricsScene)).compute();
  assert.deepEqual(batch, EXPECTED);
  const f = fictitiousSources();
  const m = createMetrics(f);
  for (const h of metricsScene) {
    addEvent(f, h);
    await m.sync();
  }
  assert.deepEqual(m.compute(), batch);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(m.compute(), batch);
  // el Gestor y el Intake mezclados, un hecho por vez: primero los del Gestor, después los del Intake
  const g = fictitiousSources();
  const n = createMetrics(g);
  for (const h of [...metricsScene.filter((x) => x.source === 'manager'), ...metricsScene.filter((x) => x.source !== 'manager')]) {
    addEvent(g, h);
    await n.sync();
  }
  assert.deepEqual(n.compute(), batch);
});

test('CA-N2: métricas: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no se cuenta de nuevo', async () => {
  const f = fictitiousSources(withRepeated(metricsScene));
  const m = createMetrics(f);
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 81 });
  assert.deepEqual(m.compute(), EXPECTED);
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(m.compute(), EXPECTED);
});

const newFromIntake: IntakeEvent = { id: 'intake:27', source: 'intake', at: atMin(700), requestId: 'P-0101', action: 'possible_duplicate', candidate: 'P-0102', confidence: 0.9 };

test('CA-N3: métricas: cursor_invalido no confirma nada, ni de los otros orígenes', async () => {
  const f = fictitiousSources(metricsScene);
  const m = createMetrics(f);
  await m.sync();
  f.manager.empty();
  f.intake.add(newFromIntake);
  assert.deepEqual(await m.sync(), { kind: 'invalid_cursor', source: 'manager' });
  assert.deepEqual(m.compute(), EXPECTED);
  assert.deepEqual(await m.sync(), { kind: 'invalid_cursor', source: 'manager' });
  assert.deepEqual(f.intake.calls.slice(-2), ['intake:26', 'intake:26'], 'el cursor del Intake no avanzó');
  assert.equal(m.compute().detectedDuplicates, 2);
  const g = fictitiousSources(metricsScene);
  const n = createMetrics(g);
  await n.sync();
  g.permissions.empty();
  assert.deepEqual(await n.sync(), { kind: 'invalid_cursor', source: 'permissions' });
});

test('CA-N4: métricas: hecho_invalido no confirma nada', async () => {
  for (const source of ['intake', 'manager', 'permissions'] as const) {
    const f = fictitiousSources(metricsScene);
    const m = createMetrics(f);
    await m.sync();
    if (source === 'intake') {
      f.intake.add(newFromIntake, { ...newFromIntake, id: 'intake:28', at: 'DATE_TRAP' });
    } else if (source === 'manager') {
      const g = metricsScene.find((h) => h.id === 'manager:47');
      assert.ok(g !== undefined && g.source === 'manager');
      f.manager.add({ ...g, id: 'manager:48', commandId: 'other', action: 'ACTION_TRAP' as unknown as 'ready' });
    } else {
      f.permissions.add({ id: 'TRAP_ID', source: 'permissions', at: atMin(700), requestId: 'P-0101', user: null, action: 'access_denied' });
    }
    const r = await m.sync();
    assert.deepEqual(r, { kind: 'invalid_event', source });
    assert.doesNotMatch(JSON.stringify(r), /TRAP/);
    assert.deepEqual(m.compute(), EXPECTED);
    assert.deepEqual(await m.sync(), { kind: 'invalid_event', source });
    assert.deepEqual(m.compute(), EXPECTED);
  }
});

test('CA-N5: métricas: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto', async () => {
  const f = fictitiousSources(metricsScene);
  const m = createMetrics(f);
  const a = m.sync();
  const b = m.sync();
  assert.equal(a, b);
  assert.deepEqual(await a, { kind: 'ok', fresh: 81 });
  assert.deepEqual([f.intake.calls, f.manager.calls, f.permissions.calls], [[null], [null], [null]]);
  f.intake.add(newFromIntake);
  f.manager.failure = new Error('x');
  await assert.rejects(m.sync(), /x/);
  assert.deepEqual(m.compute(), EXPECTED);
  f.manager.failure = null;
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 1 });
  assert.equal(m.compute().detectedDuplicates, 3);
});

test('CA-N13: cicloPorRuta da n, mediana y p90 por ruta final', async () => {
  const { cycleByTrack } = (await computed(metricsScene)).compute();
  assert.deepEqual(cycleByTrack, {
    template: { n: 4, medianMs: 150 * 60_000, p90Ms: 240 * 60_000 },
    drafting: { n: 2, medianMs: 500 * 60_000, p90Ms: 600 * 60_000 },
    specialized_review: { n: 2, medianMs: 200 * 60_000, p90Ms: 300 * 60_000 },
  });
  assert.deepEqual(Object.keys(cycleByTrack), [...TRACKS]);
});

test('CA-N13: colaPorRuta mide hasta el primer tomado, cuenta las dos colas de un escalado y deja fuera las abiertas', async () => {
  const { queueByTrack } = (await computed(metricsScene)).compute();
  assert.deepEqual(queueByTrack, {
    template: { n: 5, medianMs: 20 * 60_000, p90Ms: 40 * 60_000 },
    drafting: { n: 2, medianMs: 60 * 60_000, p90Ms: 90 * 60_000 },
    specialized_review: { n: 2, medianMs: 50 * 60_000, p90Ms: 60 * 60_000 },
  });
  assert.deepEqual(Object.keys(queueByTrack), [...TRACKS]);
  // el segundo tomado de P-0103 y el pedido abierto P-0109 no suman: sin ellos el resultado es el mismo
  const without = metricsScene.filter((h) => !(h.source === 'manager' && h.requestId === 'P-0103' && h.commandId === 'P-0103-taken-2') && h.requestId !== 'P-0109');
  assert.equal(without.length, metricsScene.length - 1 - metricsScene.filter((h) => h.requestId === 'P-0109').length, 'quitó el segundo tomado y P-0109');
  const noQueue = (await computed(number(without))).compute().queueByTrack;
  assert.deepEqual(noQueue, queueByTrack);
});

test('CA-N13: un completado sin ingresado o sin ruta no entra en el ciclo', async () => {
  const onlyThose = number(metricsScene.filter((h) => h.requestId === 'P-0110' || h.requestId === 'P-0111'));
  const noTrack = (await computed(onlyThose)).compute();
  for (const r of TRACKS) assert.deepEqual(noTrack.cycleByTrack[r], { n: 0, medianMs: null, p90Ms: null }, r);
  assert.deepEqual(noTrack.resolvedByTemplate, { numerator: 0, denominator: 0, percentage: null });
  // P-0112: ruta plantilla y completado, pero sin ingresado
  const p0112: readonly EventWithoutId[] = [
    {
      source: 'manager', at: atMin(10), requestId: 'P-0112', commandId: 'P-0112-track_assigned-1',
      actor: { kind: 'module', module: 'triage' }, from: 'in_triage', to: 'in_template', action: 'track_assigned', track: 'template',
    },
    {
      source: 'manager', at: atMin(90), requestId: 'P-0112', commandId: 'P-0112-completed-1',
      actor: { kind: 'user', id: 'carla' }, from: 'ready_for_delivery', to: 'completed', action: 'completed',
    },
  ];
  const noEntry = (await computed(number([...onlyThose, ...p0112]))).compute();
  assert.deepEqual(noEntry.cycleByTrack.template, { n: 0, medianMs: null, p90Ms: null });
  assert.deepEqual(noEntry.resolvedByTemplate, { numerator: 1, denominator: 1, percentage: 100 });
});

test('CA-N14: resueltosPorPlantilla es 4 de 8 (50 %)', async () => {
  assert.deepEqual((await computed(metricsScene)).compute().resolvedByTemplate, { numerator: 4, denominator: 8, percentage: 50 });
});

test('CA-N15: incompletosAlIngresar es 3 de 10 (30 %) y un pedido con dos avisos cuenta una vez', async () => {
  assert.equal(metricsScene.filter((h) => h.source === 'intake' && h.action === 'incomplete_request').length, 4);
  assert.deepEqual((await computed(metricsScene)).compute().incompleteAtEntry, { numerator: 3, denominator: 10, percentage: 30 });
});

test('CA-N16: duplicadosDetectados es 2 y no crece al releer', async () => {
  const m = await computed(metricsScene);
  assert.equal(m.compute().detectedDuplicates, 2);
  await m.sync();
  await m.sync();
  assert.equal(m.compute().detectedDuplicates, 2);
});

test('CA-N17: escalamientos es 1 de 5 (20 %)', async () => {
  assert.deepEqual((await computed(metricsScene)).compute().escalations, { numerator: 1, denominator: 5, percentage: 20 });
});

test('CA-N18: accesosDenegados es 2 de 8 (25 %) y cuenta el acceso sin usuario', async () => {
  assert.deepEqual((await computed(metricsScene)).compute().deniedAccesses, { numerator: 2, denominator: 8, percentage: 25 });
  const onlyWithoutUser = await computed([{ id: 'permissions:1', source: 'permissions', at: atMin(1), requestId: 'P-0101', user: null, action: 'access_denied' }]);
  assert.deepEqual(onlyWithoutUser.compute().deniedAccesses, { numerator: 1, denominator: 1, percentage: 100 });
});

test('CA-N19: completadosPorPersonaSemana agrupa por persona y semana UTC en orden', async () => {
  const rows = (await computed(metricsScene)).compute().completedByPersonWeek;
  assert.deepEqual(rows, [
    { week: '2026-11-30', user: 'carla', completed: 1 },
    { week: '2026-12-07', user: 'carla', completed: 2 },
    { week: '2026-12-07', user: 'julia', completed: 1 },
    { week: '2026-12-07', user: 'pablo', completed: 2 },
    { week: '2026-12-07', user: 'tomas', completed: 2 },
    { week: '2026-12-14', user: 'julia', completed: 1 },
  ]);
  // el domingo 2026-12-06 a las 23:59 UTC cae en la semana anterior y el lunes a las 00:00 en la nueva
  const edge: readonly EventWithoutId[] = (['2026-12-06T23:59:59.999Z', '2026-12-07T00:00:00.000Z'] as const).map((at, k): EventWithoutId => ({
    source: 'manager', at, requestId: `P-09${k}`, commandId: `c-${k}`, actor: { kind: 'user', id: 'ana' },
    from: 'ready_for_delivery', to: 'completed', action: 'completed',
  }));
  assert.deepEqual((await computed(number(edge))).compute().completedByPersonWeek, [
    { week: '2026-11-30', user: 'ana', completed: 1 },
    { week: '2026-12-07', user: 'ana', completed: 1 },
  ]);
  // un completado hecho por un módulo no se cuenta por persona
  const byModule: readonly EventWithoutId[] = [{
    source: 'manager', at: atMin(5), requestId: 'P-0950', commandId: 'c', actor: { kind: 'module', module: 'manager' },
    from: 'ready_for_delivery', to: 'completed', action: 'completed',
  }];
  assert.deepEqual((await computed(number(byModule))).compute().completedByPersonWeek, []);
});

test('CA-N20: sin hechos todos los indicadores quedan en null o cero', async () => {
  const just = createMetrics(fictitiousSources());
  assert.deepEqual(just.compute(), EMPTY);
  await just.sync();
  assert.deepEqual(just.compute(), EMPTY);
  const c = just.compute();
  assert.deepEqual(c.completedByPersonWeek, []);
  assert.equal(c.detectedDuplicates, 0);
  for (const p of [c.resolvedByTemplate, c.incompleteAtEntry, c.escalations, c.deniedAccesses]) {
    assert.deepEqual(p, { numerator: 0, denominator: 0, percentage: null });
  }
  for (const r of TRACKS) {
    assert.deepEqual(c.cycleByTrack[r], { n: 0, medianMs: null, p90Ms: null });
    assert.deepEqual(c.queueByTrack[r], { n: 0, medianMs: null, p90Ms: null });
  }
});

test('CA-N20: resumir calcula mediana y p90 con el rango más cercano y devuelve null sin muestras', () => {
  assert.deepEqual(summarize([1, 2, 3, 4]), { n: 4, medianMs: 2.5, p90Ms: 4 });
  assert.deepEqual(summarize([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), { n: 10, medianMs: 5.5, p90Ms: 9 });
  assert.deepEqual(summarize([7]), { n: 1, medianMs: 7, p90Ms: 7 });
  assert.deepEqual(summarize([]), { n: 0, medianMs: null, p90Ms: null });
  // se ordena por valor y no por texto: 25 es la mediana, no 100
  assert.deepEqual(summarize([100, 9, 25]), { n: 3, medianMs: 25, p90Ms: 100 });
  const entry = [3, 1, 2];
  summarize(entry);
  assert.deepEqual(entry, [3, 1, 2], 'no ordena el arreglo recibido');
});

test('CA-N21: calcular devuelve valores iguales en objetos distintos y solo sincronizar los cambia', async () => {
  const f = fictitiousSources(metricsScene);
  const m = createMetrics(f);
  await m.sync();
  const a = m.compute();
  const b = m.compute();
  assert.deepEqual(a, b);
  assert.notEqual(a, b);
  assert.notEqual(a.cycleByTrack, b.cycleByTrack);
  assert.notEqual(a.cycleByTrack.template, b.cycleByTrack.template);
  assert.notEqual(a.completedByPersonWeek, b.completedByPersonWeek);
  assert.notEqual(a.deniedAccesses, b.deniedAccesses);
  // mutar el primero no cambia el segundo ni a las métricas
  (a.cycleByTrack.template as unknown as Record<string, unknown>)['n'] = 99;
  (a.deniedAccesses as unknown as Record<string, unknown>)['numerator'] = 99;
  (a.completedByPersonWeek as unknown as unknown[]).length = 0;
  assert.deepEqual(b, EXPECTED);
  assert.deepEqual(m.compute(), EXPECTED);
  // solo sincronizar cambia el resultado
  assert.deepEqual(m.compute(), m.compute());
  f.permissions.add({ id: 'permissions:9', source: 'permissions', at: atMin(600), requestId: 'P-0101', user: 'ana', action: 'access_denied' });
  assert.deepEqual(m.compute(), EXPECTED);
  await m.sync();
  assert.deepEqual(m.compute().deniedAccesses, { numerator: 3, denominator: 9, percentage: 3 * 100 / 9 });
});

test('CA-U26: los listado no cuentan en accesosDenegados y releerlos no cambia nada', async () => {
  const listings: readonly Event[] = [9, 10, 11].map((n): Event => ({
    id: `permissions:${n}`, source: 'permissions', at: atMin(600 + n), user: n === 11 ? null : 'carla', action: 'listing', count: n,
  }));
  const f = fictitiousSources([...metricsScene, ...listings]);
  const m = createMetrics(f);
  const r = await m.sync();
  assert.equal(r.kind, 'ok');
  const before = m.compute();
  assert.deepEqual(before.deniedAccesses, { numerator: 2, denominator: 8, percentage: 25 });
  assert.deepEqual(await m.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(m.compute(), before);
  assert.deepEqual(before, EXPECTED);
});
