import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_KEYS, INTAKE_EVENT_KEYS, REQUEST_STATUSES, SUMMARIES, EXAMPLE_EVENTS, SOURCES, cursorNumber } from '../../src/contract/index.ts';
import { USERS, userById } from '../fake-permissions.ts';
import type { Event, ManagerEvent } from '../../src/contract/index.ts';

test('CA-C9: USUARIOS tiene 5 solicitantes, 4 de Legales con su tarea y 1 empleado y 1 admin, con ids y emails únicos de empresa.test', () => {
  assert.equal(USERS.length, 11);
  assert.equal(new Set(USERS.map((x) => x.id)).size, 11);
  assert.equal(new Set(USERS.map((x) => x.email)).size, 11);
  for (const x of USERS) assert.match(x.email, /^[a-z.]+@empresa\.test$/);
  const requesters = USERS.flatMap((x) => (x.role === 'requester' ? [x] : []));
  assert.equal(requesters.filter((x) => x.area === 'purchasing').length, 3);
  assert.equal(requesters.filter((x) => x.area === 'sales').length, 2);
  const legal = USERS.flatMap((x) => (x.role === 'legal' ? [x] : []));
  assert.equal(legal.length, 4);
  assert.deepEqual(legal.map((x) => x.task).sort(), ['drafting', 'specialized_review', 'template', 'template']);
  const employees = USERS.flatMap((x) => (x.role === 'employee' ? [x] : []));
  assert.equal(employees.length, 1);
  assert.equal(employees[0]?.area, 'other');
  const admins = USERS.flatMap((x) => (x.role === 'admin' ? [x] : []));
  assert.deepEqual(admins.map((x) => [x.id, x.email]), [['irene', 'irene.blanco@empresa.test']]);
});

test('CA-C9: usuarioPorId encuentra a carla y devuelve undefined para un id desconocido', () => {
  const carla = userById('carla');
  assert.equal(carla?.id, 'carla');
  assert.equal(carla?.role, 'legal');
  assert.equal(userById('nobody'), undefined);
});

test('CA-C10: FICHAS tiene una ficha coherente por estado de pedido', () => {
  assert.deepEqual(Object.keys(SUMMARIES).sort(), [...REQUEST_STATUSES].sort());
  const ids = REQUEST_STATUSES.map((e) => SUMMARIES[e].id);
  assert.deepEqual([...ids].sort(), ['P-0001', 'P-0002', 'P-0003', 'P-0004', 'P-0005', 'P-0006', 'P-0007', 'P-0008']);
  const requesterEmails = new Set(USERS.flatMap((x) => (x.role === 'requester' ? [x.email] : [])));
  for (const status of REQUEST_STATUSES) {
    const f = SUMMARIES[status];
    assert.equal(f.status, status);
    assert.ok(f.requesters.length > 0);
    for (const s of f.requesters) assert.ok(requesterEmails.has(s), s);
    assert.equal(f.missing.length > 0, status === 'incomplete');
  }
  for (const e of ['received', 'incomplete', 'in_triage', 'in_specialized_review'] as const) assert.equal(SUMMARIES[e].assignee, null, e);
  for (const e of ['ready_for_delivery', 'completed'] as const) {
    const who = userById(SUMMARIES[e].assignee ?? '');
    assert.equal(who?.role, 'legal', e);
  }
});

test('CA-C10: HECHOS_EJEMPLO tiene cursores contiguos por origen, sin claves de contenido y con de/a encadenados', () => {
  for (const source of SOURCES) {
    const events = EXAMPLE_EVENTS.filter((h) => h.source === source);
    assert.ok(events.length > 0, `sin hechos de ${source}`);
    events.forEach((h, i) => {
      assert.equal(cursorNumber(source, h.id), i + 1, h.id);
      if (i > 0) assert.ok((events[i - 1]?.at ?? '') < h.at, `${h.id} no crece en el tiempo`);
    });
  }
  for (const h of EXAMPLE_EVENTS) {
    for (const key of CONTENT_KEYS) assert.equal(key in h, false, `${h.id} tiene ${key}`);
    if (h.source === 'intake') assert.deepEqual(Object.keys(h).sort(), [...INTAKE_EVENT_KEYS[h.action]].sort(), h.id);
  }
  const manager = EXAMPLE_EVENTS.filter((h: Event): h is ManagerEvent => h.source === 'manager');
  manager.forEach((h, i) => assert.equal(h.from, i === 0 ? null : manager[i - 1]?.to, h.id));
});
