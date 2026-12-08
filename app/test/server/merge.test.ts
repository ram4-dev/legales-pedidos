import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, inBoard, json, launch, launchWithPermissions, send, request, board } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const T_DUP_1 = { channel: 'email', subject: 'NDA Beta SRL', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' };
const T_DUP_2 = { channel: 'chat', body: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' };

const myRequests = async (port: number, u: string): Promise<string[]> => JSON.parse((await request(port, { path: '/api/my-requests', xUser: u })).text) as string[];
async function audit(port: number, requestId?: string): Promise<{ action: string; source: string }[]> {
  const path = requestId === undefined ? '/api/audit' : `/api/audit?requestId=${requestId}`;
  return JSON.parse((await request(port, { path, xUser: 'irene' })).text) as { action: string; source: string }[];
}

test("CA-F30: (a) Beto mentions Laura's ID in a text: new request for Beto, Laura untouched and 404 for Beto on Laura's", async () => {
  const s = await launchWithPermissions();
  try {
    const laura = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const id = laura.json['requestId'] ?? '';
    const beto = await send(s.port, 'beto', { channel: 'chat', body: `Consulta sobre ${id}, como va?` });
    assert.equal(beto.status, 200);
    assert.notEqual(beto.json['requestId'], id);
    assert.deepEqual(await myRequests(s.port, 'beto'), [beto.json['requestId']]);
    assert.deepEqual(await myRequests(s.port, 'laura'), [id]);
    assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'beto' })).status, 404);
    assert.equal((await request(s.port, { path: `/requests/${id}`, xUser: 'beto' })).status, 404);
    assert.ok(!(await audit(s.port, id)).some((e) => e.action === 'requester_added' || e.action === 'message_associated'));
  } finally { await s.close(); }
});

test('CA-F30: (b) repliesTo foreign and nonexistent: identical 404, nothing is processed and the requesters do not change', async () => {
  const s = await launchWithPermissions();
  try {
    const laura = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const before = await audit(s.port);
    const foreign = await send(s.port, 'beto', { channel: 'chat', body: T_RESP, repliesTo: laura.json['message'] });
    const nonexistent = await send(s.port, 'beto', { channel: 'chat', body: T_RESP, repliesTo: 'm-77' });
    assert.equal(foreign.status, 404);
    assert.equal(foreign.text, NOT_FOUND);
    assert.equal(nonexistent.status, 404);
    assert.equal(nonexistent.text, foreign.text);
    assert.deepEqual(foreign.headers['content-length'], nonexistent.headers['content-length']);
    assert.deepEqual(await audit(s.port), before);
    assert.deepEqual(await myRequests(s.port, 'beto'), []);
    // Laura got no data from Beto: her request is still incomplete.
    assert.equal(json(await request(s.port, { path: `/requests/${laura.json['requestId']}/status`, xUser: 'laura' }))['status'], 'incomplete');
  } finally { await s.close(); }
});

test('CA-F30: (c) Ana with T-DUP-1 after Diego becomes second requester and sees 4 keys; Sofía gets 404', async () => {
  const s = await launchWithPermissions();
  try {
    const diego = await send(s.port, 'diego', T_DUP_1);
    const ana = await send(s.port, 'ana', T_DUP_1);
    const id = diego.json['requestId'] ?? '';
    assert.equal(ana.json['requestId'], id);
    for (const path of [`/requests/${id}/status`, `/requests/${id}`]) {
      const r = await request(s.port, { path, xUser: 'ana' });
      assert.equal(r.status, 200, path);
      assert.deepEqual(Object.keys(json(r)).sort(), ['assignee', 'id', 'missing', 'status']);
      assert.doesNotMatch(r.text, /Beta/);
      assert.equal((await request(s.port, { path, xUser: 'sofia' })).status, 404, path);
    }
    assert.deepEqual(await myRequests(s.port, 'diego'), [id]);
    assert.deepEqual(await myRequests(s.port, 'ana'), [id]);
    assert.deepEqual(await myRequests(s.port, 'sofia'), []);
    assert.ok((await audit(s.port, id)).some((e) => e.action === 'requester_added'));
  } finally { await s.close(); }
});

test('CA-F29: (d) Diego with T-DUP-1 and T-DUP-2 has a single ID, one row, appears once on the board and message_associated', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await send(s.port, 'diego', T_DUP_1);
    const b = await send(s.port, 'diego', T_DUP_2);
    assert.equal(a.json['requestId'], b.json['requestId']);
    assert.notEqual(a.json['message'], b.json['message']);
    assert.deepEqual(await myRequests(s.port, 'diego'), [a.json['requestId']]);
    assert.equal(await inBoard(s.port), 1);
    assert.ok((await audit(s.port, a.json['requestId'])).some((e) => e.action === 'message_associated'));
  } finally { await s.close(); }
});

const notices = async (port: number, u: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await request(port, { path: '/api/notifications', xUser: u })).text) as Record<string, unknown>[];

test('duplicate: Diego repeats his request by chat and gets «we already had it» with the ID, through that same chat', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'diego', T_DUP_1);
    await send(s.port, 'diego', T_DUP_2);
    const id = a.json['requestId'] ?? '';
    const dup = (await notices(s.port, 'diego')).filter((n) => n['reason'] === 'duplicate');
    assert.equal(dup.length, 1);
    assert.deepEqual(Object.keys(dup[0] ?? {}).sort(), ['at', 'channel', 'eventId', 'message', 'reason', 'requestId', 'title', 'to']);
    assert.equal(dup[0]?.['requestId'], id);
    assert.equal(dup[0]?.['channel'], 'chat');
    assert.equal(dup[0]?.['title'], `${id}: we already had it`);
    assert.match(String(dup[0]?.['message']), new RegExp(`We already had this request as ${id}\\.`));
    assert.doesNotMatch(String(dup[0]?.['message']), /Beta/);
  } finally { await s.close(); }
});

test('duplicate: Ana asks for the same as Diego and learns it already exists; Diego and Sofía do not get that notice', async () => {
  const s = await launch();
  try {
    const d = await send(s.port, 'diego', T_DUP_1);
    await send(s.port, 'ana', T_DUP_1);
    const id = d.json['requestId'] ?? '';
    const fromAna = (await notices(s.port, 'ana')).filter((n) => n['reason'] === 'duplicate');
    assert.deepEqual(fromAna.map((n) => [n['requestId'], n['to'], n['channel']]), [[id, 'ana.torres@empresa.test', 'email']]);
    assert.equal((await notices(s.port, 'diego')).filter((n) => n['reason'] === 'duplicate').length, 0);
    assert.deepEqual(await notices(s.port, 'sofia'), []);
  } finally { await s.close(); }
});

test('duplicate: replying in the thread is not a duplicate and is not notified', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    assert.equal((await notices(s.port, 'laura')).filter((n) => n['reason'] === 'duplicate').length, 0);
  } finally { await s.close(); }
});
