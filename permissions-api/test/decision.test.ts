import test from 'node:test';
import assert from 'node:assert/strict';
import { SUMMARIES, fictitiousDeps } from './helpers.ts';
import { LOG_NOTICE } from '../src/query.ts';
import { decideAccess, decideBatch } from '../src/decision.ts';

test('CA-U16: si el registro falla, decidirLote y decidirAcceso dan undefined y avisan una línea fija aunque la decisión fuera permitir', async () => {
  const notices: string[] = [];
  const deps = {
    log: { record: async () => { throw new Error('registro-trampa-7c2e P-0004 carla@empresa.test'); } },
    notify: (l: string) => { notices.push(l); },
  };
  assert.equal(await decideBatch({ user: 'carla', summaries: [SUMMARIES.in_template] }, deps), undefined);
  assert.deepEqual(notices, [LOG_NOTICE]);
  assert.equal(await decideAccess({ access: 'attachment', user: 'carla', summary: SUMMARIES.in_template }, deps), undefined);
  assert.deepEqual(notices, [LOG_NOTICE, LOG_NOTICE]);
  assert.equal(LOG_NOTICE, 'permissions-api: audit log failed');
});

test('CA-U16: con registro sano, decidirLote registra un listado y decidirAcceso un hecho de acceso, y responden solo decisiones', async () => {
  const { deps, log } = fictitiousDeps();
  const batch = await decideBatch({ user: 'carla', summaries: [SUMMARIES.in_template, SUMMARIES.in_drafting, SUMMARIES.received] }, deps);
  assert.deepEqual(batch, { kind: 'ok', visible: [
    { id: 'P-0004', role: 'legal_assignee', fields: ['status', 'assignee', 'missing', 'content', 'attachments'] },
    { id: 'P-0005', role: 'legal_other', fields: ['status', 'assignee', 'missing'] },
    { id: 'P-0001', role: 'legal_other', fields: ['status', 'assignee', 'missing'] },
  ] });
  assert.deepEqual(await decideAccess({ access: 'delivery', user: 'ana', summary: SUMMARIES.completed }, deps), { kind: 'allowed' });
  assert.deepEqual(await decideAccess({ access: 'delivery', user: 'pablo', summary: SUMMARIES.completed }, deps), { kind: 'denied' });
  const l = await log.readSince(null);
  assert.ok(l.kind === 'ok');
  assert.deepEqual(l.events.map((h) => [h.action, h.user, h.action === 'listing' ? h.count : h.requestId]), [
    ['listing', 'carla', 3], ['access_allowed', 'ana', 'P-0008'], ['access_denied', 'pablo', 'P-0008'],
  ]);
});
