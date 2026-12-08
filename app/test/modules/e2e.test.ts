import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE_EVENTS } from '../../src/contract/index.ts';
import { createAudit } from '../../src/audit/index.ts';
import { createMetrics } from '../../src/metrics/index.ts';
import { createNotifications } from '../../src/notifications/index.ts';
import { fictitiousSources } from '../helpers/source.ts';

// End to end: the three modules read the example events of P-0004 from the fictitious source, each with its own cursor.
// The expected results are computed by hand from EXAMPLE_EVENTS (11 events: intake:1-5, manager:1-4, permissions:1-2).
test('E2E: the three modules over EXAMPLE_EVENTS give an inbox without content, a filterable audit and hand-computed metrics', async () => {
  const f = fictitiousSources(EXAMPLE_EVENTS);
  const notifications = createNotifications({ intake: f.intake, manager: f.manager });
  const audit = createAudit(f);
  const metrics = createMetrics(f);

  assert.deepEqual(await notifications.sync(), { kind: 'ok', fresh: 9 });   // 5 from the Intake and 4 from the Manager, all with a recipient
  assert.deepEqual(await audit.sync(), { kind: 'ok', fresh: 11 });
  assert.deepEqual(await metrics.sync(), { kind: 'ok', fresh: 11 });

  // Inbox: the only incomplete_request (intake:2) notifies laura, the only requester so far; the taken (manager:3) notifies laura and sofia.
  const inbox = notifications.inbox();
  assert.deepEqual(inbox, [
    { eventId: 'intake:2', requestId: 'P-0004', to: 'laura.gomez@empresa.test', at: '2026-12-01T09:01:00.000Z', reason: 'missing_data', status: 'incomplete', missing: ['counterparty'] },
    { eventId: 'manager:3', requestId: 'P-0004', to: 'laura.gomez@empresa.test', at: '2026-12-01T09:07:00.000Z', reason: 'taken', status: 'in_template' },
    { eventId: 'manager:3', requestId: 'P-0004', to: 'sofia.paz@empresa.test', at: '2026-12-01T09:07:00.000Z', reason: 'taken', status: 'in_template' },
  ]);
  const inboxText = JSON.stringify(inbox);
  for (const forbidden of ['subject', 'body', 'fields', 'attachments', 'commandId', 'candidate', 'confidence', 'carla']) {
    assert.ok(!inboxText.includes(forbidden), `the inbox must not contain «${forbidden}»`);
  }

  // Audit: the 11 events in the order of P-0004's life, and the filter by P-0004 returns all of them.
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
    // 'triage' appears only as a module, never the commandId 'triage-0004'
    assert.ok(!entryText.includes(forbidden), `the audit must not contain «${forbidden}»`);
  }

  // Metrics: the template queue goes from track_assigned (09:06) to the first taken (09:07) = 60 000 ms; nobody completed anything;
  // P-0004 was created incomplete = 1 of 1; it went through template and was not escalated = 0 of 1; one access allowed and one denied = 1 of 2.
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

  // Reading again changes nothing: no fresh events, inbox, entries or indicators.
  const before = { b: inbox, e: entries, i: metrics.compute() };
  assert.deepEqual(await notifications.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await audit.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await metrics.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual({ b: notifications.inbox(), e: audit.entries(), i: metrics.compute() }, before);
});
