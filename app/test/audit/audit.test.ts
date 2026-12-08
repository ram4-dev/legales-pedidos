import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Event, ManagerEvent, IntakeEvent } from '../../src/contract/index.ts';
import { createAudit } from '../../src/audit/index.ts';
import type { Audit, AuditEntry } from '../../src/audit/index.ts';
import { addEvent, fictitiousSources } from '../helpers/source.ts';
import { withRepeated, mixedScene } from '../helpers/scene.ts';

// El orden total de la escena de notificaciones (05 §6.2): intake:6 y permisos:3 empatan en `en` y desempata el origen.
const POSITION = [
  'intake:1', 'intake:2', 'intake:3', 'intake:4', 'intake:5', 'manager:1', 'manager:2', 'manager:3', 'manager:4', 'permissions:1', 'permissions:2',
  'intake:6', 'permissions:3', 'manager:5', 'manager:6', 'intake:7', 'intake:8', 'manager:7', 'manager:8', 'manager:9', 'manager:10', 'manager:11', 'manager:12',
];
const ids = (xs: readonly AuditEntry[]): string[] => xs.map((e) => e.id);

async function audited(events: readonly Event[]): Promise<Audit> {
  const a = createAudit(fictitiousSources(events));
  await a.sync();
  return a;
}

test('CA-N1: auditoría lee los tres orígenes, desde null y luego desde su cursor', async () => {
  const f = fictitiousSources(mixedScene);
  const a = createAudit(f);
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 23 });
  assert.deepEqual([f.intake.calls, f.manager.calls, f.permissions.calls], [[null], [null], [null]]);
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual([f.intake.calls.at(-1), f.manager.calls.at(-1), f.permissions.calls.at(-1)], ['intake:8', 'manager:12', 'permissions:3']);
  addEvent(f, { id: 'permissions:4', source: 'permissions', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', user: 'ana', action: 'access_allowed' });
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 1 });
  assert.equal(a.entries().length, 24);
  const empty = fictitiousSources();
  const av = createAudit(empty);
  assert.deepEqual(await av.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await av.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual([empty.intake.calls, empty.manager.calls, empty.permissions.calls], [[null, null], [null, null], [null, null]]);
  assert.deepEqual(av.entries(), []);
});

test('CA-N2: auditoría: una tanda, tandas de a uno y repetir sincronizar dan las mismas entradas', async () => {
  const batch = (await audited(mixedScene)).entries();
  assert.deepEqual(ids(batch), POSITION);
  const f = fictitiousSources();
  const a = createAudit(f);
  for (const h of mixedScene) {
    addEvent(f, h);
    await a.sync();
  }
  assert.deepEqual(a.entries(), batch);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(a.entries(), batch);
});

test('CA-N2: auditoría: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no agrega otra entrada', async () => {
  const f = fictitiousSources(withRepeated(mixedScene));
  const a = createAudit(f);
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 23 });
  assert.deepEqual(ids(a.entries()), POSITION);
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 0 });
});

const newFromIntake: IntakeEvent = { id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['type'] };

test('CA-N3: auditoría: cursor_invalido no confirma nada, ni de los otros orígenes', async () => {
  const f = fictitiousSources(mixedScene);
  const a = createAudit(f);
  await a.sync();
  const before = a.entries();
  f.manager.empty();
  f.intake.add(newFromIntake);
  assert.deepEqual(await a.sync(), { kind: 'invalid_cursor', source: 'manager' });
  assert.deepEqual(a.entries(), before);
  assert.deepEqual(await a.sync(), { kind: 'invalid_cursor', source: 'manager' });
  assert.deepEqual(f.intake.calls.slice(-2), ['intake:8', 'intake:8'], 'el cursor del Intake no avanzó');
  assert.deepEqual(a.entries(), before);
  const g = fictitiousSources(mixedScene);
  const b = createAudit(g);
  await b.sync();
  g.permissions.empty();
  assert.deepEqual(await b.sync(), { kind: 'invalid_cursor', source: 'permissions' });
});

test('CA-N4: auditoría: hecho_invalido no confirma nada', async () => {
  for (const source of ['intake', 'manager', 'permissions'] as const) {
    const f = fictitiousSources(mixedScene);
    const a = createAudit(f);
    await a.sync();
    const before = a.entries();
    if (source === 'intake') {
      f.intake.add(newFromIntake, { ...newFromIntake, id: 'intake:10', action: 'ACTION_TRAP' } as unknown as IntakeEvent);
    } else if (source === 'manager') {
      f.manager.add({ ...(mixedScene.find((h) => h.id === 'manager:12') as ManagerEvent), id: 'manager:13', commandId: 'other', at: 'DATE_TRAP' });
    } else {
      f.permissions.add({ id: 'TRAP_ID', source: 'permissions', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', user: null, action: 'access_allowed' });
    }
    const r = await a.sync();
    assert.deepEqual(r, { kind: 'invalid_event', source });
    assert.doesNotMatch(JSON.stringify(r), /TRAP/);
    assert.deepEqual(a.entries(), before);
    assert.deepEqual(await a.sync(), { kind: 'invalid_event', source });
    assert.deepEqual(a.entries(), before);
  }
});

test('CA-N5: auditoría: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto', async () => {
  const f = fictitiousSources(mixedScene);
  const a = createAudit(f);
  const p = a.sync();
  const q = a.sync();
  assert.equal(p, q);
  assert.deepEqual(await p, { kind: 'ok', fresh: 23 });
  assert.deepEqual([f.intake.calls, f.manager.calls, f.permissions.calls], [[null], [null], [null]]);
  const before = a.entries();
  f.intake.add(newFromIntake);
  f.permissions.failure = new Error('x');
  await assert.rejects(a.sync(), /x/);
  assert.deepEqual(a.entries(), before);
  f.permissions.failure = null;
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 1 });
  assert.equal(a.entries().length, 24);
});

test('CA-N10: una entrada por hecho con id, origen, en, pedidoId, quien y accion, y de y a en el Gestor', async () => {
  const a = await audited(mixedScene);
  const entries = a.entries();
  assert.equal(entries.length, 23);
  assert.equal(mixedScene.length, 23);
  for (const h of mixedScene) {
    const e = entries.find((x) => x.id === h.id);
    assert.ok(e !== undefined, h.id);
    assert.equal(e.source, h.source);
    assert.equal(e.at, h.at);
    assert.equal(e.requestId, h.requestId);
    assert.equal(e.action, h.action);
    if (h.source === 'manager') {
      assert.deepEqual(Object.keys(e).sort(), ['action', 'at', 'from', 'id', 'requestId', 'source', 'to', 'who']);
      assert.equal('from' in e && e.from, h.from);
      assert.equal('to' in e && e.to, h.to);
    } else {
      assert.deepEqual(Object.keys(e).sort(), ['action', 'at', 'id', 'requestId', 'source', 'who']);
    }
  }
  const who = (id: string) => entries.find((e) => e.id === id)?.who;
  assert.deepEqual(who('manager:1'), { kind: 'module', module: 'manager' });
  assert.deepEqual(who('manager:2'), { kind: 'module', module: 'triage' });
  assert.deepEqual(who('manager:3'), { kind: 'user', id: 'carla' });
  assert.deepEqual(who('permissions:1'), { kind: 'user', id: 'laura' });
  assert.deepEqual(who('permissions:2'), { kind: 'user', id: 'beto' });
  assert.deepEqual(who('permissions:3'), { kind: 'unidentified' });
  for (const e of entries.filter((x) => x.source === 'intake')) assert.deepEqual(e.who, { kind: 'module', module: 'intake' });
  const g1 = entries.find((e) => e.id === 'manager:1');
  assert.ok(g1 !== undefined && g1.source === 'manager');
  assert.deepEqual([g1.from, g1.to], [null, 'in_triage']);
  const g3 = entries.find((e) => e.id === 'manager:3');
  assert.ok(g3 !== undefined && g3.source === 'manager');
  assert.deepEqual([g3.from, g3.to], ['in_template', 'in_template']);
});

test('CA-N10: las entradas no copian emails, requestId, faltan, candidato ni confianza', async () => {
  const events: Event[] = [
    ...mixedScene,
    { id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', action: 'possible_duplicate', candidate: 'P-0201', confidence: 0.8 },
    { id: 'intake:10', source: 'intake', at: '2026-12-01T09:31:00.000Z', requestId: 'P-0004', action: 'message_associated', channel: 'chat', requester: 'laura.gomez@empresa.test', reason: 'thread', confidence: 1 },
  ];
  const entries = (await audited(events)).entries();
  assert.equal(entries.length, 25);
  const forbidden = ['requester', 'commandId', 'missing', 'completed', 'candidate', 'confidence', 'channel', 'type', 'reason', 'track', 'user', 'actor'];
  const keys = (x: unknown): string[] => (typeof x === 'object' && x !== null ? Object.entries(x).flatMap(([k, v]) => [k, ...keys(v)]) : []);
  for (const e of entries) for (const k of keys(e)) assert.ok(!forbidden.includes(k), `${e.id} tiene la clave ${k}`);
  const text = JSON.stringify(entries);
  assert.doesNotMatch(text, /@/);
  // los requestId que no son un cursor del Intake no aparecen en ningún lado
  for (const h of events) {
    if (h.source === 'manager' && !h.commandId.startsWith('intake:')) assert.ok(!text.includes(h.commandId), h.commandId);
  }
});

test('CA-N11: el orden es total y no depende del orden de llegada', async () => {
  const aBatch = (await audited(mixedScene)).entries();
  assert.deepEqual(ids(aBatch), POSITION);
  // Intake y permisos primero; el Gestor llega después en otra tanda
  const f = fictitiousSources(mixedScene.filter((h) => h.source !== 'manager'));
  const a = createAudit(f);
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 11 });
  for (const h of mixedScene) if (h.source === 'manager') f.manager.add(h);
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 12 });
  assert.deepEqual(a.entries(), aBatch);
  // permisos al final, después de todo lo demás
  const g = fictitiousSources(mixedScene.filter((h) => h.source !== 'permissions'));
  const b = createAudit(g);
  await b.sync();
  for (const h of mixedScene) if (h.source === 'permissions') g.permissions.add(h);
  await b.sync();
  assert.deepEqual(b.entries(), aBatch);
});

test('CA-N11: entradas filtra por pedidoId exacto', async () => {
  const a = await audited(mixedScene);
  const from = (p: string) => ids(a.entries({ requestId: p }));
  const expected = (p: string) => POSITION.filter((id) => mixedScene.find((h) => h.id === id)?.requestId === p);
  assert.equal(from('P-0004').length, 14);
  assert.deepEqual(from('P-0004'), expected('P-0004'));
  assert.deepEqual(from('P-0201'), ['permissions:3', 'intake:7', 'intake:8', 'manager:7', 'manager:8', 'manager:9']);
  assert.deepEqual(from('P-0202'), ['manager:10', 'manager:11', 'manager:12']);
  for (const bad of ['P-004', 'P-00', 'p-0004', 'P-0004 ', 'P-9999', '']) assert.deepEqual(from(bad), [], bad);
  assert.deepEqual(a.entries(), a.entries({}));
  assert.deepEqual(a.entries(), a.entries({ requestId: undefined }));
  assert.equal(a.entries().length, 23);
});

test('CA-N12: la auditoría expone solo sincronizar y entradas, y no se le puede agregar nada', async () => {
  const a = await audited(mixedScene);
  assert.deepEqual(Object.keys(a).sort(), ['entries', 'sync']);
  assert.ok(Object.isFrozen(a));
  assert.throws(() => { (a as unknown as Record<string, unknown>)['remove'] = () => undefined; }, TypeError);
  assert.throws(() => { (a as unknown as Record<string, unknown>)['entries'] = () => []; }, TypeError);
  assert.deepEqual(Object.keys(a).sort(), ['entries', 'sync']);
  assert.equal(a.entries().length, 23);
});

test('CA-N12: lo que devuelve entradas está congelado y las lecturas siguientes conservan todo', async () => {
  const f = fictitiousSources(mixedScene);
  const a = createAudit(f);
  await a.sync();
  const entries = a.entries();
  const copy = structuredClone(entries);
  assert.ok(Object.isFrozen(entries));
  assert.ok(entries.every((e) => Object.isFrozen(e) && Object.isFrozen(e.who)));
  assert.ok(Object.isFrozen(a.entries({ requestId: 'P-0004' })));
  assert.throws(() => (entries as unknown as unknown[]).push(1), TypeError);
  assert.throws(() => (entries as unknown as unknown[]).pop(), TypeError);
  assert.throws(() => (entries as unknown as unknown[]).splice(0, 1), TypeError);
  assert.throws(() => { (entries[0] as unknown as Record<string, unknown>)['action'] = 'x'; }, TypeError);
  assert.throws(() => { delete (entries[0] as unknown as Record<string, unknown>)['at']; }, TypeError);
  assert.throws(() => { (entries[0]?.who as unknown as Record<string, unknown>)['module'] = 'x'; }, TypeError);
  assert.deepEqual(a.entries(), copy);
  assert.notEqual(a.entries(), entries, 'cada llamada devuelve un array nuevo');
  f.permissions.add({ id: 'permissions:4', source: 'permissions', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', user: 'ana', action: 'access_allowed' });
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 1 });
  const after = a.entries();
  assert.equal(after.length, 24);
  assert.deepEqual(after.filter((e) => e.id !== 'permissions:4'), copy);
});

test('CA-N12: no hay operación para editar ni borrar entradas (typecheck)', async () => {
  const a = await audited(mixedScene);
  // Nunca se ejecuta: solo comprueba que el compilador rechaza editar, borrar o reasignar.
  function attempts(): void {
    // @ts-expect-error la auditoría no tiene borrar
    a.remove('intake:1');
    // @ts-expect-error la auditoría no tiene editar
    a.edit('intake:1', {});
    // @ts-expect-error las entradas son de solo lectura
    a.entries()[0].action = 'x';
    // @ts-expect-error el array de entradas es de solo lectura
    a.entries().push();
  }
  void attempts;
  assert.equal(typeof a.sync, 'function');
});

test('CA-U26: un listado da una entrada con id, origen, en, quien, accion y cantidad, sin pedidoId, que el filtro por pedido excluye', async () => {
  const at = '2026-12-01T09:30:00.000Z';
  const a = await audited([
    ...mixedScene,
    { id: 'permissions:4', source: 'permissions', at, user: 'carla', action: 'listing', count: 5 },
    { id: 'permissions:5', source: 'permissions', at: '2026-12-01T09:31:00.000Z', user: null, action: 'listing', count: 0 },
  ]);
  const e4 = a.entries().find((e) => e.id === 'permissions:4');
  const e5 = a.entries().find((e) => e.id === 'permissions:5');
  assert.deepEqual(e4, { id: 'permissions:4', source: 'permissions', at, who: { kind: 'user', id: 'carla' }, action: 'listing', count: 5 });
  assert.deepEqual(e5, { id: 'permissions:5', source: 'permissions', at: '2026-12-01T09:31:00.000Z', who: { kind: 'unidentified' }, action: 'listing', count: 0 });
  assert.equal(e4 !== undefined && 'requestId' in e4, false);
  assert.ok(Object.isFrozen(e4));
  for (const p of ['P-0004', 'P-0201']) assert.ok(!ids(a.entries({ requestId: p })).some((i) => i === 'permissions:4' || i === 'permissions:5'));
  assert.deepEqual(await a.sync(), { kind: 'ok', fresh: 0 });
  assert.equal(a.entries().length, 25);
});
