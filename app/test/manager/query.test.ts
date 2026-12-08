import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockLog } from '../../src/manager/query.ts';
import { createManagerInMemory, createRepositoryInMemory } from '../../src/manager/memory.ts';
import type { RequestData } from '../../src/manager/query.ts';
import { userById } from '../fake-permissions.ts';

const NOW = '2026-12-02T10:00:00.000Z';
const INCOMPLETE: RequestData = {
  id: 'P-0001', type: 'nda', requesters: ['laura@empresa.test'], status: 'incomplete',
  fields: {}, missing: ['counterparty', 'purpose'], messages: ['chat:1'], attachments: [],
};
const REFERRED: RequestData = {
  id: 'P-0002', type: 'nda', requesters: ['diego@empresa.test'], status: 'received',
  fields: { counterparty: 'Beta SRL', purpose: 'evaluar distribucion' }, missing: [], messages: ['m1@empresa.test', 'chat:7'],
  attachments: [{ name: 'borrador.pdf', mimeType: 'application/pdf', sha256: 'a'.repeat(64), bytes: 10 }],
};

const build = async () => {
  const manager = createManagerInMemory({ now: () => NOW, user: userById });
  await manager.run({ type: 'enter', commandId: 'i2', requestId: 'P-0002', requestType: 'nda' });
  await manager.run({ type: 'assign_track', commandId: 'a2', requestId: 'P-0002', track: 'template' });
  await manager.run({ type: 'take', commandId: 't2', requestId: 'P-0002', by: 'carla' });
  const repo = createRepositoryInMemory({ now: () => NOW });
  const c = createMockLog(manager, repo);
  c.receive(INCOMPLETE);
  c.receive(REFERRED);
  return c;
};

test('registro del Gestor (mock): un pedido incompleto sale con el estado y lo que falta del Intake, sin responsable', async () => {
  const c = await build();
  assert.deepEqual(await c.request('P-0001'), {
    id: 'P-0001', type: 'nda', referred: false, lastMessage: 'chat:1',
    summary: { id: 'P-0001', status: 'incomplete', assignee: null, missing: ['counterparty', 'purpose'], requesters: ['laura@empresa.test'] },
  });
});

test('registro del Gestor (mock): un pedido derivado sale con el estado y el responsable del Gestor', async () => {
  const c = await build();
  const p = await c.request('P-0002');
  assert.equal(p?.referred, true);
  assert.deepEqual(p?.summary, { id: 'P-0002', status: 'in_template', assignee: 'carla', missing: [], requesters: ['diego@empresa.test'] });
  assert.equal(p?.lastMessage, 'chat:7');
});

test('registro del Gestor (mock): pedidos() en orden de creación; un ID que no existe da undefined en todo', async () => {
  const c = await build();
  assert.deepEqual((await c.requests()).map((p) => p.id), ['P-0001', 'P-0002']);
  assert.equal(await c.request('P-0099'), undefined);
  assert.equal(await c.detail('P-0099'), undefined);
  assert.equal(await c.attachment('P-0099', 0), undefined);
});

test('registro del Gestor (mock): detalle y adjunto por posición, sin el sha256 en el detalle', async () => {
  const c = await build();
  assert.deepEqual(await c.detail('P-0002'), {
    content: { fields: { counterparty: 'Beta SRL', purpose: 'evaluar distribucion' }, versions: [] },
    attachments: [{ name: 'borrador.pdf', mimeType: 'application/pdf', bytes: 10 }],
  });
  assert.equal((await c.attachment('P-0002', 0))?.sha256, 'a'.repeat(64));
  assert.equal(await c.attachment('P-0002', 1), undefined);
});

test('registro del Gestor (mock): recibir guarda una copia; una nueva entrega la reemplaza sin cambiar el orden', async () => {
  const c = await build();
  const changed = { ...INCOMPLETE, status: 'received' as const, missing: [], fields: { counterparty: 'Acme SA', purpose: 'evaluar integracion' } };
  c.receive(changed);
  changed.fields.counterparty = 'other';   // la copia del Gestor no cambia si el que entregó modifica su objeto
  assert.deepEqual((await c.requests()).map((p) => p.id), ['P-0001', 'P-0002']);
  assert.equal((await c.request('P-0001'))?.summary.status, 'received');
  assert.equal((await c.detail('P-0001'))?.content.fields.counterparty, 'Acme SA');
});
