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

test('Manager log (mock): an incomplete request comes out with the Intake status and missing fields, with no assignee', async () => {
  const c = await build();
  assert.deepEqual(await c.request('P-0001'), {
    id: 'P-0001', type: 'nda', referred: false, lastMessage: 'chat:1',
    summary: { id: 'P-0001', status: 'incomplete', assignee: null, missing: ['counterparty', 'purpose'], requesters: ['laura@empresa.test'] },
  });
});

test('Manager log (mock): a referred request comes out with the Manager status and assignee', async () => {
  const c = await build();
  const p = await c.request('P-0002');
  assert.equal(p?.referred, true);
  assert.deepEqual(p?.summary, { id: 'P-0002', status: 'in_template', assignee: 'carla', missing: [], requesters: ['diego@empresa.test'] });
  assert.equal(p?.lastMessage, 'chat:7');
});

test('Manager log (mock): requests() in creation order; an unknown ID gives undefined everywhere', async () => {
  const c = await build();
  assert.deepEqual((await c.requests()).map((p) => p.id), ['P-0001', 'P-0002']);
  assert.equal(await c.request('P-0099'), undefined);
  assert.equal(await c.detail('P-0099'), undefined);
  assert.equal(await c.attachment('P-0099', 0), undefined);
});

test('Manager log (mock): detail and attachment by position, with no sha256 in the detail', async () => {
  const c = await build();
  assert.deepEqual(await c.detail('P-0002'), {
    content: { fields: { counterparty: 'Beta SRL', purpose: 'evaluar distribucion' }, versions: [] },
    attachments: [{ name: 'borrador.pdf', mimeType: 'application/pdf', bytes: 10 }],
  });
  assert.equal((await c.attachment('P-0002', 0))?.sha256, 'a'.repeat(64));
  assert.equal(await c.attachment('P-0002', 1), undefined);
});

test('Manager log (mock): receive stores a copy; a new delivery replaces it without changing the order', async () => {
  const c = await build();
  const changed = { ...INCOMPLETE, status: 'received' as const, missing: [], fields: { counterparty: 'Acme SA', purpose: 'evaluar integracion' } };
  c.receive(changed);
  changed.fields.counterparty = 'other';   // the Manager copy does not change if the sender modifies its object
  assert.deepEqual((await c.requests()).map((p) => p.id), ['P-0001', 'P-0002']);
  assert.equal((await c.request('P-0001'))?.summary.status, 'received');
  assert.equal((await c.detail('P-0001'))?.content.fields.counterparty, 'Acme SA');
});
