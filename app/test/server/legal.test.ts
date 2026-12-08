import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, action, assigned, basicFlow, json, launch, launchWithPermissions, send, request, upload, board } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
// Manager audit entries for a request, as Irene sees them.
async function fromManager(port: number, requestId: string): Promise<{ action: string; who: { id?: string } }[]> {
  const r = await request(port, { path: `/api/audit?requestId=${requestId}`, xUser: 'irene' });
  return (JSON.parse(r.text) as { source: string; action: string; who: { id?: string } }[]).filter((e) => e.source === 'manager');
}

const COMPLETE = 'Necesito un NDA con Zeta SA para evaluar compras';

async function requestInTemplate(port: number): Promise<string> {
  const r = await send(port, 'laura', { channel: 'chat', body: T_INC });
  await send(port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: r.json['message'] });
  return r.json['requestId'] ?? '';
}

test('CA-F13: the empty board has incomplete and assigned, with no queues', async () => {
  const s = await launch();
  try {
    assert.deepEqual(await board(s.port, 'carla'), { incomplete: [], mine: [] });
  } finally { await s.close(); }
});

test('CA-F12: incomplete and assigned with rows of exact keys, with no content or attachments', async () => {
  const s = await launch();
  try {
    const inc = (await send(s.port, 'laura', { channel: 'chat', body: T_INC })).json['requestId'];
    const comp = (await send(s.port, 'ana', { channel: 'chat', body: COMPLETE })).json['requestId'];
    const t = await board(s.port, 'pablo');
    assert.deepEqual(t.incomplete, [{ id: inc, type: 'nda', status: 'incomplete', assignee: null, missing: ['counterparty', 'purpose'] }]);
    assert.deepEqual(t.mine, []);
    assert.deepEqual((await board(s.port, 'carla')).mine, [{ id: comp, type: 'nda', status: 'in_template', assignee: 'carla', missing: [] }]);
    assert.doesNotMatch(JSON.stringify(t), /content|attachments|Zeta|fields/);
    // Once completed in the thread, it leaves «Incomplete» and dispatch assigns it to Pablo, who has less load.
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: 'm-1' });
    const t2 = await board(s.port, 'pablo');
    assert.deepEqual(t2.incomplete, []);
    assert.deepEqual(t2.mine.map((f) => f.id), [inc]);
  } finally { await s.close(); }
});

test('CA-F14: dispatch assigns the request to Carla with a single «taken»; take is no longer a Legal action', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await requestInTemplate(s.port);
    assert.deepEqual((await board(s.port, 'carla')).mine, [{ id, type: 'nda', status: 'in_template', assignee: 'carla', missing: [] }]);
    for (const u of ['carla', 'pablo', 'julia']) {
      const r = await action(s.port, u, `r-${u}`, 'take', id);
      assert.equal(r.status, 400, u);
      assert.deepEqual(json(r), { kind: 'error', error: 'invalid_json' });
    }
    // A single «taken», under Carla's name: dispatch requested it.
    const taken = (await fromManager(s.port, id)).filter((e) => e.action === 'taken');
    assert.equal(taken.length, 1);
    assert.equal(taken[0]?.who.id, 'carla');
    assert.deepEqual(await assigned(s.port), { carla: [id], pablo: [], julia: [], tomas: [] });
  } finally { await s.close(); }
});

test('CA-F15: escalate moves it to specialized review and dispatch assigns it to Tomás; the same commandId does not repeat', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await requestInTemplate(s.port);
    assert.equal((await action(s.port, 'carla', 'e-2', 'escalate', id)).status, 200);
    assert.deepEqual((await board(s.port, 'tomas')).mine, [{ id, type: 'nda', status: 'in_specialized_review', assignee: 'tomas', missing: [] }]);
    assert.deepEqual((await board(s.port, 'carla')).mine, []);
    const repeated = await action(s.port, 'carla', 'e-2', 'escalate', id);
    assert.equal(repeated.status, 200);
    assert.deepEqual(json(repeated), { kind: 'no_change' });
    const reused = await action(s.port, 'carla', 'e-2', 'mark_ready', id);
    assert.equal(reused.status, 409);
    assert.equal(json(reused)['error'], 'command_id_reused');
    const outside = await action(s.port, 'tomas', 'e-4', 'escalate', id);
    assert.equal(outside.status, 409);
    assert.deepEqual(json(outside), { kind: 'error', error: 'invalid_transition', status: 'in_specialized_review', command: 'escalate' });
    assert.deepEqual((await fromManager(s.port, id)).filter((e) => e.action === 'taken').map((e) => e.who.id), ['carla', 'tomas']);
  } finally { await s.close(); }
});

test('CA-F16: versions 1 and 2, empty 400, over 1 MiB 413, non-assignee 409 and the repository stores nothing extra', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await requestInTemplate(s.port);
    const v1 = await upload(s.port, 'carla', 'v-1', id, 'one');
    assert.equal(v1.status, 200);
    assert.deepEqual(json(v1), { kind: 'applied', version: 1 });
    assert.deepEqual(json(await upload(s.port, 'carla', 'v-2', id, 'two two')), { kind: 'applied', version: 2 });
    assert.deepEqual(json(await upload(s.port, 'carla', 'v-2', id, 'two two')), { kind: 'no_change' });

    const empty = await upload(s.port, 'carla', 'v-3', id, '');
    assert.equal(empty.status, 400);
    assert.equal(json(empty)['error'], 'empty_content');
    const exact = await upload(s.port, 'carla', 'v-4', id, new Uint8Array(1024 * 1024).fill(65));
    assert.equal(exact.status, 200);
    assert.equal(json(exact)['version'], 3);
    const large = await upload(s.port, 'carla', 'v-5', id, new Uint8Array(1024 * 1024 + 1).fill(65));
    assert.equal(large.status, 413);
    assert.deepEqual(json(large), { kind: 'error', error: 'too_large' });
    const huge = await upload(s.port, 'carla', 'v-6', id, new Uint8Array(1_200_000).fill(65));
    assert.equal(huge.status, 413);

    const foreign = await upload(s.port, 'pablo', 'v-7', id, 'from Pablo');
    assert.equal(foreign.status, 409);
    assert.equal(json(foreign)['error'], 'not_assignee');

    const detail = json(await request(s.port, { path: `/requests/${id}`, xUser: 'carla' }));
    const versions = (detail['content'] as { versions: { version: number; bytes: number; uploadedBy: string }[] }).versions;
    assert.deepEqual(versions.map((v) => [v.version, v.uploadedBy]), [[1, 'carla'], [2, 'carla'], [3, 'carla']]);
  } finally { await s.close(); }
});

test('CA-F16: invalid base64 and a malformed body give 400 invalid_json', async () => {
  const s = await launch();
  try {
    const id = await requestInTemplate(s.port);
    for (const body of [
      { commandId: 'b-1', requestId: id, contentBase64: '@@@@' },
      { commandId: 'b-1', requestId: id, contentBase64: 'abc' },
      { commandId: 'b-1', requestId: id },
      { commandId: '', requestId: id, contentBase64: 'YQ==' },
      { commandId: 'x'.repeat(101), requestId: id, contentBase64: 'YQ==' },
      { commandId: 'b-1', requestId: 'P-1', contentBase64: 'YQ==' },
    ]) {
      const r = await request(s.port, { method: 'POST', path: '/api/legal/versions', xUser: 'carla', body });
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
      assert.deepEqual(json(r), { kind: 'error', error: 'invalid_json' });
    }
  } finally { await s.close(); }
});

test('CA-F17: complete before ready gives invalid_transition; another Legal person gives not_assignee', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await requestInTemplate(s.port);
    const before = await action(s.port, 'carla', 'l-1', 'complete', id);
    assert.equal(before.status, 409);
    assert.deepEqual(json(before), { kind: 'error', error: 'invalid_transition', status: 'in_template', command: 'complete' });
    const foreign = await action(s.port, 'pablo', 'l-2', 'mark_ready', id);
    assert.equal(foreign.status, 409);
    assert.equal(json(foreign)['error'], 'not_assignee');
    // Without a version there is nothing to deliver.
    const empty = await action(s.port, 'carla', 'l-2b', 'mark_ready', id);
    assert.equal(empty.status, 409);
    assert.deepEqual(json(empty), { kind: 'error', error: 'no_version' });
    assert.equal((await upload(s.port, 'carla', 'l-2c', id, 'documento final')).status, 200);
    assert.equal((await action(s.port, 'carla', 'l-3', 'mark_ready', id)).status, 200);
    assert.equal(json(await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' }))['status'], 'ready_for_delivery');
    assert.equal(json(await action(s.port, 'pablo', 'l-4', 'complete', id))['error'], 'not_assignee');
    assert.equal((await action(s.port, 'carla', 'l-5', 'complete', id)).status, 200);
    const mine = (await board(s.port, 'carla')).mine;
    assert.deepEqual(mine.map((f) => f.status), ['completed']);
  } finally { await s.close(); }
});

test('CA-F18: Laura, Beto and Irene get the single 404 on the three routes, with an existing or nonexistent ID, and nothing changes', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await requestInTemplate(s.port);
    const beforeManager = (await fromManager(s.port, id)).map((e) => e.action);
    for (const u of ['laura', 'beto', 'irene']) {
      for (const pid of [id, 'P-9999']) {
        const rs = [
          await request(s.port, { path: '/api/legal/board', xUser: u }),
          await action(s.port, u, `n-${u}`, 'mark_ready', pid),
          await upload(s.port, u, `n-${u}`, pid, 'x'),
          await request(s.port, { method: 'POST', path: '/api/legal/actions', xUser: u, body: { garbage: 1 } }),
        ];
        for (const r of rs) {
          assert.equal(r.status, 404, `${u} ${pid}`);
          assert.equal(r.text, NOT_FOUND);
        }
      }
    }
    assert.deepEqual((await board(s.port, 'carla')).mine.map((f) => [f.id, f.status]), [[id, 'in_template']]);
    // The 404s added no Manager entries: only the entry, the track and the dispatch assignment.
    assert.deepEqual((await fromManager(s.port, id)).map((e) => e.action), beforeManager);
    assert.deepEqual(beforeManager, ['entered', 'track_assigned', 'taken']);
    assert.equal(json(await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' }))['status'], 'in_template');
  } finally { await s.close(); }
});

test('CA-F22: GET /requests/{id} by Carla returns the fields and the uploaded version; Pablo and Laura get 4 keys', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await requestInTemplate(s.port);
    await upload(s.port, 'carla', 'd-2', id, 'borrador ficticio');
    const carla = await request(s.port, { path: `/requests/${id}`, xUser: 'carla' });
    assert.equal(carla.status, 200);
    const c = json(carla) as { content: { fields: unknown; versions: Record<string, unknown>[] }; attachments: unknown[] };
    assert.deepEqual(Object.keys(c).sort(), ['assignee', 'attachments', 'content', 'id', 'missing', 'status']);
    assert.deepEqual(c.content.fields, { counterparty: 'Acme SA', purpose: 'evaluar integracion' });
    assert.deepEqual(c.attachments, []);
    assert.equal(c.content.versions.length, 1);
    assert.deepEqual(Object.keys(c.content.versions[0] ?? {}).sort(), ['at', 'bytes', 'link', 'requestId', 'sha256', 'uploadedBy', 'version']);
    assert.doesNotMatch(carla.text, /borrador ficticio/);
    for (const u of ['pablo', 'laura']) {
      const r = await request(s.port, { path: `/requests/${id}`, xUser: u });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(json(r)).sort(), ['assignee', 'id', 'missing', 'status'], u);
      assert.doesNotMatch(r.text, /Acme|evaluar/);
    }
    assert.equal((await request(s.port, { path: `/requests/${id}`, xUser: 'beto' })).status, 404);
  } finally { await s.close(); }
});

test('CA-F20: after the flow, Laura sees completed and assignee carla through /status, without content', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await basicFlow(s.port);
    const r = await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' });
    assert.deepEqual(json(r), { id, status: 'completed', assignee: 'carla', missing: [] });
    assert.doesNotMatch(r.text, /Acme|evaluar/);
  } finally { await s.close(); }
});

test('CA-F13: another method on the Legal routes gives the single 404', async () => {
  const s = await launch();
  try {
    for (const [method, path] of [['POST', '/api/legal/board'], ['GET', '/api/legal/actions'], ['GET', '/api/legal/versions'], ['PUT', '/api/legal/actions']] as const) {
      const r = await request(s.port, { method, path, xUser: 'carla' });
      assert.equal(r.status, 404, `${method} ${path}`);
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('CA-F16: after any response, each version_uploaded in the audit has its version in the repository and vice versa', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await requestInTemplate(s.port);
    const b = (await send(s.port, 'ana', { channel: 'chat', body: COMPLETE })).json['requestId'] ?? '';
    // Dispatch splits them: the first to Carla and the second to Pablo.
    const assignee: Record<string, string> = { [a]: 'carla', [b]: 'pablo' };
    assert.deepEqual(await assigned(s.port), { carla: [a], pablo: [b], julia: [], tomas: [] });

    const versions = async (p: string): Promise<number> =>
      ((json(await request(s.port, { path: `/requests/${p}`, xUser: assignee[p] ?? '' }))['content'] as { versions: unknown[] }).versions).length;
    const consistent = async (step: string): Promise<void> => {
      for (const p of [a, b]) {
        const uploads = (await fromManager(s.port, p)).filter((e) => e.action === 'version_uploaded').length;
        assert.equal(await versions(p), uploads, `${step}: ${p}`);
      }
    };
    const steps: [string, string, string, string, number][] = [
      // [description, user, commandId, request, expected status]
      ['R on the first', 'carla', 'R', a, 200],
      ['the same R on the second with other content', 'pablo', 'R', b, 200],
      ['R repeated on the second with other content', 'pablo', 'R', b, 409],
      ['a non-assignee', 'pablo', 'R2', a, 409],
      ['R repeated on the first', 'carla', 'R', a, 200],
    ];
    const contents: Record<string, string> = { [a]: 'one', [b]: 'two' };
    for (const [step, user, commandId, p, status] of steps) {
      const body = step.includes('other content') && status === 409 ? 'different' : (contents[p] ?? '');
      const r = await upload(s.port, user, commandId, p, body);
      assert.equal(r.status, status, `${step}: ${r.text}`);
      await consistent(step);
    }
    const empty = await upload(s.port, 'carla', 'R3', a, '');
    assert.equal(empty.status, 400);
    await consistent('empty');
    assert.equal(await versions(a), 1);
    assert.equal(await versions(b), 1);
  } finally { await s.close(); }
});
