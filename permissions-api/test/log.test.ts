import test from 'node:test';
import assert from 'node:assert/strict';
import { AccessLog } from '../src/log.ts';
import type { EventSource, PermissionsEvent } from '../../contract/src/index.ts';

const CLOCK = '2026-12-06T12:00:00.000Z';
const createLog = (): AccessLog => new AccessLog(() => CLOCK);
const access = { requestId: 'P-0003', user: 'ana', action: 'access_allowed' } as const;

test('CA-P18: con el registro vacío, leerDesde(null) devuelve ok sin hechos y cursor null', async () => {
  assert.deepEqual(await createLog().readSince(null), { kind: 'ok', events: [], cursor: null });
});

test('CA-P18: registrar pone id permisos:<n> contiguo, origen permisos y en del reloj, y congela el hecho', async () => {
  const r = createLog();
  const a = await r.record(access);
  const b = await r.record({ requestId: 'P-9999', user: null, action: 'access_denied' });
  assert.deepEqual(a, { id: 'permissions:1', source: 'permissions', at: CLOCK, requestId: 'P-0003', user: 'ana', action: 'access_allowed' });
  assert.equal(b.id, 'permissions:2');
  assert.equal(b.user, null);
  assert.ok(Object.isFrozen(a) && Object.isFrozen(b));
});

test('CA-P18: leer desde el último cursor devuelve solo lo nuevo y sin novedades devuelve el mismo cursor', async () => {
  const r = createLog();
  await r.record(access);
  const first = await r.readSince(null);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  assert.equal(first.cursor, 'permissions:1');
  assert.deepEqual(await r.readSince('permissions:1'), { kind: 'ok', events: [], cursor: 'permissions:1' });
  await r.record(access);
  const fresh = await r.readSince('permissions:1');
  assert.equal(fresh.kind, 'ok');
  if (fresh.kind !== 'ok') return;
  assert.deepEqual(fresh.events.map((h) => h.id), ['permissions:2']);
  assert.equal(fresh.cursor, 'permissions:2');
});

test('CA-P18: un cursor mal formado, de otro origen o posterior al último da cursor_invalido sin rechazar', async () => {
  const r = createLog();
  await r.record(access);
  for (const c of ['permissions:0', 'permissions:x', '', 'intake:1', 'permissions:2']) {
    assert.deepEqual(await r.readSince(c), { kind: 'invalid_cursor' }, c);
  }
});

test('CA-P18: 20 registros concurrentes reciben ids únicos y contiguos, y modificar lo leído no cambia el registro', async () => {
  const r = createLog();
  const events = await Promise.all(Array.from({ length: 20 }, () => r.record(access)));
  assert.deepEqual(events.map((h) => h.id), Array.from({ length: 20 }, (_, i) => `permissions:${i + 1}`));
  const read = await r.readSince(null);
  assert.equal(read.kind, 'ok');
  if (read.kind !== 'ok') return;
  (read.events as PermissionsEvent[]).length = 0;
  const other = await r.readSince(null);
  assert.equal(other.kind === 'ok' ? other.events.length : -1, 20);
});

test('CA-P18: RegistroAccesos cumple FuenteHechos<HechoPermisos> y registrar rechaza id, origen, en y claves de contenido (typecheck)', async () => {
  const f: EventSource<PermissionsEvent> = new AccessLog();
  assert.equal(typeof f.readSince, 'function');
  const r = createLog();
  const base = { requestId: 'P-0003', user: 'ana', action: 'access_allowed' } as const;
  // @ts-expect-error id lo pone el registro
  await r.record({ ...base, id: 'permissions:9' });
  // @ts-expect-error origen lo pone el registro
  await r.record({ ...base, source: 'permissions' });
  // @ts-expect-error en lo pone el registro
  await r.record({ ...base, at: CLOCK });
  // @ts-expect-error el hecho no lleva contenido
  await r.record({ ...base, body: 'x' });
});

test('CA-U16: registrar un listado guarda exactamente id, origen, en, usuario, accion y cantidad, congelado y con cursor contiguo', async () => {
  const r = createLog();
  const a = await r.record(access);
  const l = await r.record({ user: 'carla', action: 'listing', count: 4 });
  const empty = await r.record({ user: null, action: 'listing', count: 0 });
  assert.deepEqual(l, { id: 'permissions:2', source: 'permissions', at: CLOCK, user: 'carla', action: 'listing', count: 4 });
  assert.deepEqual(Object.keys(l), ['id', 'source', 'at', 'user', 'action', 'count']);
  assert.deepEqual(empty, { id: 'permissions:3', source: 'permissions', at: CLOCK, user: null, action: 'listing', count: 0 });
  assert.ok(Object.isFrozen(l) && Object.isFrozen(empty));
  assert.deepEqual(Object.keys(a), ['id', 'source', 'at', 'requestId', 'user', 'action']);
  const read = await r.readSince(null);
  assert.equal(read.kind === 'ok' ? read.events.length : -1, 3);
  assert.equal(read.kind === 'ok' ? read.cursor : null, 'permissions:3');
});
