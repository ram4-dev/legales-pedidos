import test from 'node:test';
import assert from 'node:assert/strict';
import { SIGNATURE_HEADER, ACCESS_PATH, FIELDS_PATH, VISIBLE_PATH, signWithBody } from '../../contract/src/index.ts';
import type { RequestSummary } from '../../contract/src/index.ts';
import { SUMMARIES, TEST_SECRET, fictitiousDeps, launch, request } from './helpers.ts';

test('CA-U14: las consultas internas devuelven solo id, rol y campos, clase o la lista de campos, sin correos, trampas, estados ni faltantes de las fichas recibidas', async () => {
  const d = fictitiousDeps();
  const s = await launch({ ...d.deps, internal: { secret: TEST_SECRET, events: d.log } });
  try {
    const trap = (f: RequestSummary): RequestSummary => ({
      ...f, requesters: ['trampa-7c2e@empresa.test'], assignee: f.assignee === null ? null : 'assignee-trap-7c2e', content: 'content-trap-7c2e',
    } as RequestSummary);
    const summaries = Object.values(SUMMARIES).map(trap);
    const post = async (path: string, body: unknown): Promise<string> => {
      const bytes = Buffer.from(JSON.stringify(body));
      const signature = await signWithBody(TEST_SECRET, 'POST', path, bytes, Math.floor(Date.now() / 1000));
      const r = await request(s.port, { method: 'POST', path, headers: { [SIGNATURE_HEADER]: signature }, body: bytes });
      assert.equal(r.status, 200, path);
      return r.body;
    };
    const outputs: string[] = [];
    for (const u of ['ana', 'beto', 'carla', 'pablo', 'laura', 'irene', 'zoe', null]) {
      const batch = await post(VISIBLE_PATH, { user: u, summaries });
      outputs.push(batch);
      const visible = (JSON.parse(batch) as { visible: object[] }).visible;
      for (const v of visible) assert.deepEqual(Object.keys(v).sort(), ['fields', 'id', 'role']);
      for (const access of ['attachment', 'delivery']) {
        const p = await post(ACCESS_PATH, { access, user: u, summary: summaries[3] });
        assert.deepEqual(Object.keys(JSON.parse(p) as object), ['kind']);
        outputs.push(p);
      }
      const c = await post(FIELDS_PATH, { user: u, requestId: summaries[3]?.id, summary: summaries[3] });
      assert.deepEqual(Object.keys(JSON.parse(c) as object), ['kind', 'fields']);
      outputs.push(c);
    }
    const events = await d.log.readSince(null);
    assert.ok(events.kind === 'ok');
    outputs.push(JSON.stringify(events.events));
    const statuses = [...new Set(summaries.map((f) => f.status)), 'counterparty'];
    for (const t of outputs) {
      for (const forbidden of ['@', 'trap', ...statuses]) assert.ok(!t.includes(forbidden), `${forbidden} en ${t}`);
    }
  } finally {
    await s.close();
  }
});
