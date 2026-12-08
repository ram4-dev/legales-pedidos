import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CONTENT_KEYS } from '../../src/contract/index.ts';
import type { ManagerCommand } from '../../src/contract/index.ts';
import { createManagerInMemory, createRepositoryInMemory } from '../../src/manager/memory.ts';
import { userById } from '../fake-permissions.ts';

const ID = 'P-0042';
const NOW = '2026-12-02T10:00:00.000Z';
const fresh = async () => {
  const g = createManagerInMemory({ now: () => NOW, user: userById });
  await g.run({ type: 'enter', commandId: 'i1', requestId: ID, requestType: 'nda' });
  await g.run({ type: 'assign_track', commandId: 'a1', requestId: ID, track: 'template' });
  return g;
};
const cmd = (type: 'take' | 'escalate' | 'mark_ready' | 'complete', by: 'carla' | 'pablo' | 'julia' | 'tomas', commandId: string): ManagerCommand =>
  ({ type, commandId, requestId: ID, by });
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

test('CA-F14: ingresar y asignar ruta dejan el pedido en la cola; tomar lo saca', async () => {
  const g = await fresh();
  assert.deepEqual((await g.queue('template')).map((p) => p.id), [ID]);
  assert.deepEqual(await g.queue('drafting'), []);
  const julia = await g.run(cmd('take', 'julia', 't0'));
  assert.equal(julia.kind, 'error');
  if (julia.kind === 'error') assert.equal(julia.error, 'other_task');
  assert.equal((await g.queue('template')).length, 1);
  const carla = await g.run(cmd('take', 'carla', 't1'));
  assert.equal(carla.kind, 'applied');
  assert.deepEqual(await g.queue('template'), []);
  const p = await g.request(ID);
  assert.ok(p !== undefined && 'assignee' in p && p.assignee === 'carla');
  const pablo = await g.run(cmd('take', 'pablo', 't2'));
  assert.equal(pablo.kind, 'error');
  if (pablo.kind === 'error') assert.deepEqual(pablo, { kind: 'error', error: 'already_taken', assignee: 'carla' });
});

test('CA-F14: el mismo requestId da sin_cambio y no suma hecho', async () => {
  const g = await fresh();
  await g.run(cmd('take', 'carla', 't1'));
  const before = await g.readSince(null);
  const d = await g.run(cmd('take', 'carla', 't1'));
  assert.equal(d.kind, 'no_change');
  const after = await g.readSince(null);
  assert.ok(before.kind === 'ok' && after.kind === 'ok');
  if (before.kind === 'ok' && after.kind === 'ok') {
    assert.equal(after.events.length, before.events.length);
    assert.equal(after.events.filter((h) => h.action === 'taken').length, 1);
  }
});

test('CA-F15: escalar deja revisión especializada sin responsable; fuera de plantilla es transicion_invalida', async () => {
  const g = await fresh();
  await g.run(cmd('take', 'carla', 't1'));
  assert.equal((await g.run(cmd('escalate', 'carla', 'e1'))).kind, 'applied');
  const p = await g.request(ID);
  assert.ok(p !== undefined && p.status === 'in_specialized_review' && p.assignee === null);
  assert.deepEqual((await g.queue('specialized_review')).map((x) => x.id), [ID]);
  assert.equal((await g.run(cmd('take', 'tomas', 't3'))).kind, 'applied');
  const other = await g.run(cmd('escalate', 'tomas', 'e2'));
  assert.equal(other.kind, 'error');
  if (other.kind === 'error') assert.equal(other.error, 'invalid_transition');
});

test('CA-F16: subir_version de un no responsable da no_es_responsable', async () => {
  const g = await fresh();
  await g.run(cmd('take', 'carla', 't1'));
  const d = await g.run({ type: 'upload_version', commandId: 's1', requestId: ID, by: 'pablo', sha256: 'a'.repeat(64), bytes: 1 });
  assert.equal(d.kind, 'error');
  if (d.kind === 'error') assert.equal(d.error, 'not_assignee');
});

test('CA-F17: completar antes de listo es transicion_invalida; listo y completar aplican', async () => {
  const g = await fresh();
  await g.run(cmd('take', 'carla', 't1'));
  const before = await g.run(cmd('complete', 'carla', 'c0'));
  assert.equal(before.kind, 'error');
  if (before.kind === 'error') assert.equal(before.error, 'invalid_transition');
  assert.equal((await g.run(cmd('mark_ready', 'carla', 'l1'))).kind, 'applied');
  assert.equal((await g.run(cmd('complete', 'carla', 'c1'))).kind, 'applied');
  assert.equal((await g.request(ID))?.status, 'completed');
  assert.deepEqual((await g.requests()).map((p) => p.id), [ID]);
});

test('leerDesde: null, cursor válido, pasado del final y de otro origen', async () => {
  const g = await fresh();
  await g.run(cmd('take', 'carla', 't1'));
  const all = await g.readSince(null);
  assert.ok(all.kind === 'ok');
  if (all.kind !== 'ok') return;
  assert.deepEqual(all.events.map((h) => h.id), ['manager:1', 'manager:2', 'manager:3']);
  assert.equal(all.cursor, 'manager:3');
  const rest = await g.readSince('manager:1');
  assert.ok(rest.kind === 'ok');
  if (rest.kind === 'ok') assert.deepEqual(rest.events.map((h) => h.id), ['manager:2', 'manager:3']);
  const end = await g.readSince('manager:3');
  assert.deepEqual(end, { kind: 'ok', events: [], cursor: 'manager:3' });
  assert.deepEqual(await g.readSince('manager:4'), { kind: 'invalid_cursor' });
  assert.deepEqual(await g.readSince('intake:1'), { kind: 'invalid_cursor' });
  assert.deepEqual(await g.readSince('manager:0'), { kind: 'invalid_cursor' });
});

test('los hechos tienen las claves de su acción y ninguna de contenido', async () => {
  const g = await fresh();
  await g.run(cmd('take', 'carla', 't1'));
  const r = await g.readSince(null);
  assert.ok(r.kind === 'ok');
  if (r.kind !== 'ok') return;
  const base = ['id', 'source', 'at', 'requestId', 'commandId', 'actor', 'from', 'to', 'action'];
  const extra: Record<string, string[]> = { entered: ['type'], track_assigned: ['track'], taken: [] };
  for (const h of r.events) {
    assert.deepEqual(Object.keys(h).sort(), [...base, ...(extra[h.action] ?? [])].sort());
    for (const k of CONTENT_KEYS) assert.equal(k in h, false, k);
  }
});

test('repositorio: vacío, versiones 1 y 2, vigente y copias', async () => {
  const r = createRepositoryInMemory({ now: () => NOW });
  assert.deepEqual(await r.uploadVersion({ commandId: 'v0', requestId: ID, by: 'carla', content: new Uint8Array() }), { kind: 'error', error: 'empty_content' });
  assert.equal(await r.current(ID), undefined);
  const b1 = new Uint8Array([1, 2, 3]);
  const s1 = await r.uploadVersion({ commandId: 'v1', requestId: ID, by: 'carla', content: b1 });
  assert.ok(s1.kind === 'upload');
  if (s1.kind === 'upload') {
    assert.equal(s1.version.version, 1);
    assert.equal(s1.version.sha256, sha(b1));
    assert.equal(s1.version.bytes, 3);
    assert.equal(s1.version.uploadedBy, 'carla');
    assert.equal(s1.version.at, NOW);
    assert.equal(s1.version.link, `internal:documents/${ID}/v1`);
  }
  const s2 = await r.uploadVersion({ commandId: 'v2', requestId: ID, by: 'carla', content: new Uint8Array([9]) });
  assert.ok(s2.kind === 'upload' && s2.version.version === 2);
  assert.equal((await r.current(ID))?.version, 2);
  assert.deepEqual((await r.history(ID)).map((v) => v.version), [1, 2]);
  b1[0] = 99;
  const c = await r.content(ID, 1);
  assert.deepEqual([...(c ?? [])], [1, 2, 3]);
  c![0] = 77;
  assert.deepEqual([...((await r.content(ID, 1)) ?? [])], [1, 2, 3]);
  assert.equal(await r.content(ID, 5), undefined);
});

test('repositorio: mismo requestId y contenido es sin_cambio; con otro contenido, request_id_reusado', async () => {
  const r = createRepositoryInMemory();
  const s = await r.uploadVersion({ commandId: 'v1', requestId: ID, by: 'carla', content: new Uint8Array([1]) });
  const dup = await r.uploadVersion({ commandId: 'v1', requestId: ID, by: 'carla', content: new Uint8Array([1]) });
  assert.ok(s.kind === 'upload');
  if (s.kind === 'upload') assert.deepEqual(dup, { kind: 'no_change', reason: 'repeated', version: s.version });
  assert.deepEqual(await r.uploadVersion({ commandId: 'v1', requestId: ID, by: 'carla', content: new Uint8Array([2]) }), { kind: 'error', error: 'command_id_reused' });
  assert.equal((await r.history(ID)).length, 1);
});

test('repositorio: el requestId se revisa por pedido, igual que en el Gestor: el mismo en dos pedidos da dos versiones subida', async () => {
  const r = createRepositoryInMemory();
  const a = await r.uploadVersion({ commandId: 'R', requestId: ID, by: 'carla', content: new Uint8Array([1]) });
  const b = await r.uploadVersion({ commandId: 'R', requestId: 'P-0043', by: 'carla', content: new Uint8Array([2]) });
  assert.ok(a.kind === 'upload' && b.kind === 'upload', JSON.stringify([a, b]));
  assert.equal((await r.history(ID)).length, 1);
  assert.equal((await r.history('P-0043')).length, 1);
  assert.deepEqual([...((await r.content('P-0043', 1)) ?? [])], [2]);
  // En cada pedido sigue valiendo: mismo contenido es sin_cambio y otro contenido es request_id_reusado.
  assert.equal((await r.uploadVersion({ commandId: 'R', requestId: 'P-0043', by: 'carla', content: new Uint8Array([2]) })).kind, 'no_change');
  assert.deepEqual(await r.uploadVersion({ commandId: 'R', requestId: 'P-0043', by: 'carla', content: new Uint8Array([3]) }), { kind: 'error', error: 'command_id_reused' });
  assert.deepEqual(await r.uploadVersion({ commandId: 'R', requestId: ID, by: 'carla', content: new Uint8Array([9]) }), { kind: 'error', error: 'command_id_reused' });
  assert.equal((await r.history('P-0043')).length, 1);
});
