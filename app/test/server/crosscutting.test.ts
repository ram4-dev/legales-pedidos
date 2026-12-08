import test from 'node:test';
import assert from 'node:assert/strict';
import { USERS } from '../fake-permissions.ts';
import { basicFlow, launch, launchWithPermissions, request } from './helpers.ts';
import type { WithPermissions } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
type Log = Record<string, unknown>;

const read = async (port: number, user: string, path: string): Promise<{ status: number; text: string; body: Log[] }> => {
  const r = await request(port, { path, xUser: user });
  return { status: r.status, text: r.text, body: r.status === 200 ? (JSON.parse(r.text) as Log[]) : [] };
};

// Full flow plus the two queries of CA-F20 and CA-F21 (Laura sees it, Beto does not).
async function flowWithQueries(s: WithPermissions): Promise<string> {
  const id = await basicFlow(s.port);
  assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' })).status, 200);
  assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'beto' })).status, 404);
  return id;
}

test('CA-F26: Laura has missing_data, taken and completed for her request and nothing else; with exact keys and the email only in to', async () => {
  const s = await launch();
  try {
    const id = await basicFlow(s.port);
    const r = await read(s.port, 'laura', '/api/notifications');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map((n) => n['reason']), ['missing_data', 'taken', 'completed']);
    const keys = r.body.map((n) => Object.keys(n).sort());
    assert.deepEqual(keys[0], ['at', 'channel', 'eventId', 'message', 'missing', 'reason', 'replied', 'requestId', 'status', 'title', 'to']);
    assert.deepEqual(keys[1], ['at', 'channel', 'eventId', 'message', 'reason', 'requestId', 'status', 'title', 'to']);
    assert.deepEqual(keys[2], ['at', 'attachment', 'channel', 'eventId', 'message', 'reason', 'requestId', 'status', 'title', 'to']);
    // «Completed» goes out as a reply in Laura's chat, with the current version attached.
    assert.equal(r.body[2]?.['channel'], 'chat');
    assert.deepEqual(r.body[2]?.['attachment'], { name: `${id}-v1`, bytes: 17, version: 1 });
    assert.equal(r.body[2]?.['message'], `${id} is complete. ${id}-v1 is attached.\n\nLegal`);
    // The missing-data notice is a message that asks for each field and is answered in the same thread.
    assert.equal(r.body[0]?.['title'], `${id}: missing data`);
    assert.match(String(r.body[0]?.['message']), /- Contraparte:\n- Propósito:/);
    assert.match(String(r.body[0]?.['message']), /Reply to this message/);
    // Laura already replied in the thread: the data request is marked replied.
    assert.equal(r.body[0]?.['replied'], true);
    for (const n of r.body) {
      assert.equal(n['requestId'], id);
      assert.equal(n['to'], 'laura.gomez@empresa.test');
    }
    assert.deepEqual(r.body[0]?.['missing'], ['counterparty', 'purpose']);
    // No content and no mention of who took the request; the only email is the one in `to`.
    assert.doesNotMatch(r.text, /Acme|evaluar|carla|assignee|borrador/i);
    assert.equal((r.text.match(/@/g) ?? []).length, 3);
  } finally { await s.close(); }
});

test("CA-F26: Carla, Pablo and Beto do not see other people's notifications; Irene sees the full inbox", async () => {
  const s = await launch();
  try {
    await basicFlow(s.port);
    const laura = await read(s.port, 'laura', '/api/notifications');
    for (const u of USERS.map((x) => x.id).filter((x) => x !== 'laura' && x !== 'irene')) {
      const r = await read(s.port, u, '/api/notifications');
      assert.equal(r.status, 200, u);
      assert.deepEqual(r.body, [], u);
    }
    const irene = await read(s.port, 'irene', '/api/notifications');
    assert.deepEqual(irene.body, laura.body);
  } finally { await s.close(); }
});

test("CA-F26: Irene's inbox includes the notifications of all requesters, each with its to", async () => {
  const s = await launch();
  try {
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'laura', body: { channel: 'chat', body: 'Necesito un NDA' } });
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'diego', body: { channel: 'chat', body: 'Quiero un NDA para un proveedor nuevo' } });
    const irene = await read(s.port, 'irene', '/api/notifications');
    assert.deepEqual(irene.body.map((n) => n['to']).sort(), ['diego.alvarez@empresa.test', 'laura.gomez@empresa.test']);
    assert.equal((await read(s.port, 'diego', '/api/notifications')).body.length, 1);
  } finally { await s.close(); }
});

test('CA-F26: without a valid identity notifications give the single 404', async () => {
  const s = await launch();
  try {
    for (const xUser of [undefined, 'Laura', 'nobody']) {
      const r = await request(s.port, xUser === undefined ? { path: '/api/notifications' } : { path: '/api/notifications', xUser });
      assert.equal(r.status, 404);
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('CA-F27: audit and metrics give the single 404 to the 10 non-admin identities', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await flowWithQueries(s);
    const others = USERS.filter((u) => u.role !== 'admin');
    assert.equal(others.length, 10);
    for (const u of others) {
      for (const path of ['/api/audit', `/api/audit?requestId=${id}`, '/api/metrics']) {
        const r = await request(s.port, { path, xUser: u.id });
        assert.equal(r.status, 404, `${u.id} ${path}`);
        assert.equal(r.text, NOT_FOUND);
      }
    }
    for (const path of ['/api/audit', '/api/metrics']) assert.equal((await request(s.port, { path })).status, 404);
  } finally { await s.close(); }
});

test('CA-F28: the filtered audit contains the flow subsequence in order, without content', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await flowWithQueries(s);
    const r = await read(s.port, 'irene', `/api/audit?requestId=${id}`);
    assert.equal(r.status, 200);
    const who = (e: Log): string => {
      const q = e['who'] as { kind: string; id?: string };
      return q.kind === 'user' ? (q.id ?? '') : '';
    };
    const expected: [string, string, string][] = [
      ['intake', 'request_created', ''], ['intake', 'incomplete_request', ''], ['intake', 'message_associated', ''],
      ['intake', 'data_completed', ''], ['intake', 'referred_to_triage', ''],
      ['manager', 'entered', ''], ['manager', 'track_assigned', ''], ['manager', 'taken', 'carla'],
      ['manager', 'version_uploaded', 'carla'], ['manager', 'ready', 'carla'], ['manager', 'completed', 'carla'],
      ['permissions', 'access_allowed', 'laura'], ['permissions', 'access_denied', 'beto'],
    ];
    let i = 0;
    for (const e of r.body) {
      const [source, action, q] = expected[i] ?? [];
      if (e['source'] === source && e['action'] === action && (q === '' || who(e) === q)) i++;
    }
    assert.equal(i, expected.length, `incomplete subsequence: ${r.body.map((e) => `${String(e['source'])}:${String(e['action'])}`).join(' ')}`);
    for (const e of r.body) {
      assert.equal(e['requestId'], id);
      for (const k of Object.keys(e)) assert.ok(['id', 'source', 'at', 'requestId', 'who', 'action', 'from', 'to'].includes(k), k);
    }
    assert.doesNotMatch(r.text, /Acme|evaluar|borrador|@/);
    const all = await read(s.port, 'irene', '/api/audit');
    assert.ok(all.body.length >= r.body.length);
    assert.equal((await read(s.port, 'irene', '/api/audit?requestId=P-9999')).body.length, 0);
  } finally { await s.close(); }
});

test('CA-F28: the metrics reflect the flow', async () => {
  const s = await launchWithPermissions();
  try {
    await flowWithQueries(s);
    const r = await request(s.port, { path: '/api/metrics', xUser: 'irene' });
    assert.equal(r.status, 200);
    const m = JSON.parse(r.text) as {
      completedByPersonWeek: { user: string; completed: number }[];
      incompleteAtEntry: { numerator: number }; deniedAccesses: { numerator: number };
    };
    assert.ok((m.completedByPersonWeek.find((x) => x.user === 'carla')?.completed ?? 0) >= 1);
    assert.ok(m.incompleteAtEntry.numerator >= 1);
    assert.ok(m.deniedAccesses.numerator >= 1);
    assert.deepEqual(Object.keys(m).sort(), ['completedByPersonWeek', 'cycleByTrack', 'deniedAccesses', 'detectedDuplicates', 'escalations', 'incompleteAtEntry', 'queueByTrack', 'resolvedByTemplate']);
  } finally { await s.close(); }
});

test('CA-F28: another method on audit, metrics and notifications gives the single 404', async () => {
  const s = await launchWithPermissions();
  try {
    for (const path of ['/api/audit', '/api/metrics', '/api/notifications']) {
      const r = await request(s.port, { method: 'POST', path, xUser: 'irene', body: {} });
      assert.equal(r.status, 404, path);
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('CA-F26: a data request stays pending until the requester replies with what is missing', async () => {
  const s = await launch();
  try {
    const r1 = await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'sofia', body: { channel: 'chat', body: 'Hola, necesito ayuda con un contrato' } });
    const { requestId, message } = JSON.parse(r1.text) as { requestId: string; message: string };
    const before = await read(s.port, 'sofia', '/api/notifications');
    assert.deepEqual(before.body.map((n) => [n['requestId'], n['missing'], n['replied']]), [[requestId, ['type'], false]]);
    // Replies only the type: the first data request is marked replied and another one arrives with what the NDA still lacks.
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'sofia', body: { channel: 'chat', body: 'Es un NDA', repliesTo: message } });
    const middle = await read(s.port, 'sofia', '/api/notifications');
    assert.deepEqual(middle.body.map((n) => [n['missing'], n['replied']]), [[['type'], true], [['counterparty', 'purpose'], false]]);
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'sofia', body: { channel: 'chat', body: 'Contraparte: Beta SRL\nPropósito: evaluar una alianza', repliesTo: message } });
    const end = await read(s.port, 'sofia', '/api/notifications');
    assert.ok(end.body.filter((n) => n['reason'] === 'missing_data').every((n) => n['replied'] === true));
  } finally { await s.close(); }
});
