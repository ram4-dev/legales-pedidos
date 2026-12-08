import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE_EVENTS } from '../../src/contract/index.ts';
import { createAudit } from '../../src/audit/index.ts';
import { createMetrics } from '../../src/metrics/index.ts';
import { createNotifications } from '../../src/notifications/index.ts';
import { fictitiousSources } from '../helpers/source.ts';

// Punta a punta: los tres módulos leen los hechos de ejemplo de P-0004 por la fuente ficticia, cada uno con su cursor.
// Los resultados esperados están calculados a mano a partir de HECHOS_EJEMPLO (11 hechos: intake:1-5, gestor:1-4, permisos:1-2).
test('E2E: los tres módulos sobre HECHOS_EJEMPLO dan bandeja sin contenido, auditoría filtrable y métricas calculadas a mano', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  const notifications = createNotifications({ intake: f.intake, manager: f.manager });
  const audit = createAudit(f);
  const metrics = createMetrics(f);

  assert.deepEqual(await notifications.sync(), { kind: 'ok', fresh: 9 });   // 5 del Intake y 4 del Gestor, todos con destinatario
  assert.deepEqual(await audit.sync(), { kind: 'ok', fresh: 11 });
  assert.deepEqual(await metrics.sync(), { kind: 'ok', fresh: 11 });

  // Bandeja: el único pedido_incompleto (intake:2) avisa a laura, la única solicitante hasta ahí; el tomado (gestor:3) avisa a laura y sofia.
  const inbox = notifications.inbox();
  assert.deepEqual(inbox, [
    { eventId: 'intake:2', requestId: 'P-0004', to: 'laura.gomez@empresa.test', at: '2026-12-01T09:01:00.000Z', reason: 'missing_data', status: 'incomplete', missing: ['counterparty'] },
    { eventId: 'manager:3', requestId: 'P-0004', to: 'laura.gomez@empresa.test', at: '2026-12-01T09:07:00.000Z', reason: 'taken', status: 'in_template' },
    { eventId: 'manager:3', requestId: 'P-0004', to: 'sofia.paz@empresa.test', at: '2026-12-01T09:07:00.000Z', reason: 'taken', status: 'in_template' },
  ]);
  const inboxText = JSON.stringify(inbox);
  for (const forbidden of ['subject', 'body', 'fields', 'attachments', 'commandId', 'candidate', 'confidence', 'carla']) {
    assert.ok(!inboxText.includes(forbidden), `la bandeja no debe contener «${forbidden}»`);
  }

  // Auditoría: los 11 hechos en el orden de la vida de P-0004, y el filtro por P-0004 los devuelve todos.
  const entries = audit.entries();
  assert.deepEqual(entries.map((e) => e.id), EXAMPLE_EVENTS.map((h) => h.id));
  assert.deepEqual(audit.entries({ requestId: 'P-0004' }), entries);
  assert.deepEqual(audit.entries({ requestId: 'P-0999' }), []);
  assert.deepEqual(entries.map((e) => e.who), [
    { kind: 'module', module: 'intake' }, { kind: 'module', module: 'intake' }, { kind: 'module', module: 'intake' },
    { kind: 'module', module: 'intake' }, { kind: 'module', module: 'intake' },
    { kind: 'module', module: 'manager' }, { kind: 'module', module: 'triage' },
    { kind: 'user', id: 'carla' }, { kind: 'user', id: 'carla' },
    { kind: 'user', id: 'laura' }, { kind: 'user', id: 'beto' },
  ]);
  assert.deepEqual(entries[5], {
    id: 'manager:1', source: 'manager', at: '2026-12-01T09:05:00.000Z', requestId: 'P-0004', who: { kind: 'module', module: 'manager' },
    action: 'entered', from: null, to: 'in_triage',
  });
  const entryText = JSON.stringify(entries);
  for (const forbidden of ['@', 'empresa.test', 'missing', 'counterparty', 'commandId', 'triage-0004', 'candidate', 'confidence']) {
    // 'triage' aparece solo como módulo, nunca el requestId 'triage-0004'
    assert.ok(!entryText.includes(forbidden), `la auditoría no debe contener «${forbidden}»`);
  }

  // Métricas: la cola de plantilla va de ruta_asignada (09:06) al primer tomado (09:07) = 60 000 ms; nadie completó nada;
  // P-0004 se creó e incompleto = 1 de 1; pasó por plantilla y no se escaló = 0 de 1; un acceso permitido y uno denegado = 1 de 2.
  const empty = { n: 0, medianMs: null, p90Ms: null };
  assert.deepEqual(metrics.compute(), {
    completedByPersonWeek: [],
    cycleByTrack: { template: empty, drafting: empty, specialized_review: empty },
    queueByTrack: { template: { n: 1, medianMs: 60_000, p90Ms: 60_000 }, drafting: empty, specialized_review: empty },
    resolvedByTemplate: { numerator: 0, denominator: 0, percentage: null },
    incompleteAtEntry: { numerator: 1, denominator: 1, percentage: 100 },
    detectedDuplicates: 0,
    escalations: { numerator: 0, denominator: 1, percentage: 0 },
    deniedAccesses: { numerator: 1, denominator: 2, percentage: 50 },
  });

  // Releer no cambia nada: ni nuevos, ni bandeja, ni entradas, ni indicadores.
  const before = { b: inbox, e: entries, i: metrics.compute() };
  assert.deepEqual(await notifications.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await audit.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await metrics.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual({ b: notifications.inbox(), e: audit.entries(), i: metrics.compute() }, before);
});
