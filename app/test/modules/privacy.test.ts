import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTAKE_ACTIONS, CONTENT_KEYS } from '../../src/contract/index.ts';
import { USERS } from '../fake-permissions.ts';
import type { Event } from '../../src/contract/index.ts';
import { createAudit } from '../../src/audit/index.ts';
import { createMetrics, PENDING } from '../../src/metrics/index.ts';
import { createNotifications } from '../../src/notifications/index.ts';
import { fictitiousSources } from '../helpers/source.ts';
import type { FictitiousSources } from '../helpers/source.ts';
import { withTrap, mixedScene, trapScene } from '../helpers/scene.ts';

const MANAGER_ACTIONS = ['entered', 'track_assigned', 'taken', 'escalated', 'data_requested', 'version_uploaded', 'ready', 'completed'];
const PERMISSIONS_ACTIONS = ['access_allowed', 'access_denied'];
const TRAP_KEYS = ['subject', 'body', 'fields', 'attachments', 'text', 'sourceId', 'detail', 'extra'];
const FORBIDDEN: readonly string[] = [...CONTENT_KEYS, 'detail', 'extra'];

function modules(f: FictitiousSources) {
  return { n: createNotifications({ intake: f.intake, manager: f.manager }), a: createAudit(f), m: createMetrics(f) };
}

async function outputs() {
  const f = fictitiousSources(trapScene);
  const { n, a, m } = modules(f);
  const results = { notifications: await n.sync(), audit: await a.sync(), metrics: await m.sync() };
  const requests = [...new Set(trapScene.map((h) => h.requestId))];
  return {
    results,
    inbox: n.inbox(),
    entries: a.entries(),
    byRequest: requests.map((p) => a.entries({ requestId: p })),
    indicators: m.compute(),
  };
}

// Todas las claves de un valor, recursivamente.
function keys(x: unknown): string[] {
  if (Array.isArray(x)) return x.flatMap(keys);
  if (typeof x === 'object' && x !== null) return Object.entries(x).flatMap(([k, v]) => [k, ...keys(v)]);
  return [];
}
const sorted = (x: object): string[] => Object.keys(x).sort();

test('CA-N25: las salidas de los tres módulos no contienen TRAMPA ni claves de contenido', async () => {
  // la escena cubre todas las acciones y cada hecho trae las claves de contenido y los valores trampa
  assert.equal(trapScene.length, 27);
  const actionsOf = (source: Event['source']) => new Set(trapScene.filter((h) => h.source === source).map((h) => h.action));
  assert.deepEqual([...actionsOf('intake')].sort(), [...INTAKE_ACTIONS].sort());
  assert.deepEqual([...actionsOf('manager')].sort(), [...MANAGER_ACTIONS].sort());
  assert.deepEqual([...actionsOf('permissions')].sort(), [...PERMISSIONS_ACTIONS].sort());
  for (const h of trapScene) for (const k of TRAP_KEYS) assert.ok(k in h, `${h.id} no trae ${k}`);
  assert.match(JSON.stringify(trapScene), /SUBJECT_TRAP.*BODY_TRAP/s);
  assert.ok(trapScene.some((h) => h.source === 'manager' && h.commandId.startsWith('REQ_TRAP_')));
  assert.ok(trapScene.some((h) => h.source === 'intake' && h.action === 'possible_duplicate' && h.candidate === 'CANDIDATE_TRAP'));

  const s = await outputs();
  // las salidas no están vacías: el test no pasa por vacío
  assert.deepEqual([...new Set(s.inbox.map((x) => x.reason))].sort(), ['completed', 'missing_data', 'taken']);
  assert.equal(s.entries.length, 27);
  assert.ok(s.byRequest.every((e) => e.length > 0));
  assert.ok(s.indicators.detectedDuplicates > 0);
  assert.ok(s.indicators.escalations.numerator > 0);
  assert.ok(s.indicators.deniedAccesses.numerator > 0);
  assert.equal(PENDING.length, 9);

  const all: readonly (readonly [string, unknown])[] = [
    ['inbox', s.inbox], ['entries', s.entries], ['entradas por pedido', s.byRequest], ['compute', s.indicators],
    ['PENDING', PENDING], ['results', s.results],
  ];
  for (const [name, output] of all) {
    assert.doesNotMatch(JSON.stringify(output), /TRAP/, name);
    for (const k of keys(output)) assert.ok(!FORBIDDEN.includes(k), `${name} tiene la clave ${k}`);
  }
});

test('CA-N25: las claves de cada objeto de salida son exactamente las del tipo', async () => {
  const s = await outputs();
  for (const x of s.inbox) {
    assert.deepEqual(sorted(x), x.reason === 'missing_data'
      ? ['at', 'eventId', 'missing', 'reason', 'requestId', 'status', 'to']
      : ['at', 'eventId', 'reason', 'requestId', 'status', 'to']);
  }
  const who = new Set<string>();
  for (const e of s.entries) {
    assert.deepEqual(sorted(e), e.source === 'manager'
      ? ['action', 'at', 'from', 'id', 'requestId', 'source', 'to', 'who']
      : ['action', 'at', 'id', 'requestId', 'source', 'who']);
    who.add(e.who.kind);
    assert.deepEqual(sorted(e.who), e.who.kind === 'user' ? ['id', 'kind'] : e.who.kind === 'module' ? ['kind', 'module'] : ['kind']);
  }
  assert.deepEqual([...who].sort(), ['module', 'unidentified', 'user']);
  const i = s.indicators;
  assert.deepEqual(sorted(i), [
    'completedByPersonWeek', 'cycleByTrack', 'deniedAccesses', 'detectedDuplicates',
    'escalations', 'incompleteAtEntry', 'queueByTrack', 'resolvedByTemplate',
  ]);
  for (const r of [i.cycleByTrack, i.queueByTrack]) {
    assert.deepEqual(sorted(r), ['drafting', 'specialized_review', 'template']);
    for (const x of Object.values(r)) assert.deepEqual(sorted(x), ['medianMs', 'n', 'p90Ms']);
  }
  for (const p of [i.resolvedByTemplate, i.incompleteAtEntry, i.escalations, i.deniedAccesses]) {
    assert.deepEqual(sorted(p), ['denominator', 'numerator', 'percentage']);
  }
  for (const row of i.completedByPersonWeek) assert.deepEqual(sorted(row), ['completed', 'user', 'week']);
  for (const p of PENDING) assert.deepEqual(sorted(p), ['indicator', 'reason']);
  assert.deepEqual(sorted(s.results.notifications), ['fresh', 'kind', 'noRecipient']);
  assert.deepEqual(sorted(s.results.audit), ['fresh', 'kind']);
  assert.deepEqual(sorted(s.results.metrics), ['fresh', 'kind']);
});

test('CA-N25: los emails solo salen como para de la bandeja', async () => {
  const s = await outputs();
  const emails = new Set(USERS.map((u) => u.email));
  assert.ok(s.inbox.length > 0);
  for (const x of s.inbox) assert.ok(emails.has(x.to), x.to);
  assert.doesNotMatch(JSON.stringify(s.inbox.map(({ to: _to, ...rest }) => rest)), /@/);
  for (const [name, output] of [
    ['entries', s.entries], ['entradas por pedido', s.byRequest], ['compute', s.indicators], ['PENDING', PENDING], ['results', s.results],
  ] as const) {
    assert.doesNotMatch(JSON.stringify(output), /@/, name);
  }
  // y la escena con emails reales de prueba sí los trae: el test no pasa por vacío
  assert.match(JSON.stringify(mixedScene), /@empresa\.test/);
});

test('CA-N25: un hecho inválido con valores trampa no aparece en el resultado', async () => {
  const base = (source: Event['source']): Event => {
    const h = trapScene.find((x) => x.source === source);
    assert.ok(h !== undefined);
    return h;
  };
  const broken: readonly (readonly [Event['source'], Event])[] = [
    ['intake', { ...withTrap(base('intake')), action: 'ACTION_TRAP' } as unknown as Event],
    ['manager', { ...withTrap(base('manager')), at: 'DATE_TRAP' } as unknown as Event],
    ['permissions', { ...withTrap(base('permissions')), id: 'TRAP_ID' } as unknown as Event],
  ];
  for (const [source, brokenOne] of broken) {
    const f = fictitiousSources(trapScene);
    const { n, a, m } = modules(f);
    const readers = source === 'permissions' ? [a, m] : [n, a, m];
    if (source === 'intake') f.intake.add(brokenOne as never);
    else if (source === 'manager') f.manager.add(brokenOne as never);
    else f.permissions.add(brokenOne as never);
    for (const module of readers) {
      const r = await module.sync();
      assert.deepEqual(r, { kind: 'invalid_event', source });
      assert.deepEqual(sorted(r), ['kind', 'source']);
      assert.doesNotMatch(JSON.stringify(r), /TRAP/);
    }
    // no confirmó nada: las salidas siguen vacías
    assert.deepEqual(a.entries(), []);
    assert.deepEqual(m.compute().completedByPersonWeek, []);
    assert.deepEqual(n.inbox(), []);
  }
  // el notificador no lee permisos: un hecho inválido de permisos no lo afecta
  const g = fictitiousSources(trapScene);
  g.permissions.add({ ...withTrap(base('permissions')), id: 'TRAP_ID' } as never);
  assert.equal((await createNotifications({ intake: g.intake, manager: g.manager }).sync()).kind, 'ok');
});
