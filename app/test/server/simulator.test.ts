import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, launch, launchWithPermissions, send, request } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const path = '/api/simulator/messages';

test('CA-F6: Laura sends T-INC by chat and gets the request and m-1; «Sent» has no body or subject', async () => {
  const s = await launch();
  try {
    const r = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { requestId: 'P-0001', message: 'm-1' });
    const e = await request(s.port, { path: '/api/simulator/sent', xUser: 'laura' });
    const rows = JSON.parse(e.text) as Record<string, unknown>[];
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0] ?? {}).sort(), ['at', 'channel', 'message', 'requestId']);
    assert.equal(rows[0]?.['channel'], 'chat');
    assert.doesNotMatch(e.text, /NDA/);
    const other = await request(s.port, { path: '/api/simulator/sent', xUser: 'beto' });
    assert.equal(other.text, '[]');
  } finally { await s.close(); }
});

test('CA-F6: by email with subject and body it also goes through the Intake', async () => {
  const s = await launchWithPermissions();
  try {
    const r = await send(s.port, 'laura', { channel: 'email', subject: 'NDA Acme', body: 'Necesito un NDA con Acme SA para evaluar integracion' });
    assert.equal(r.status, 200);
    const statusRes = await request(s.port, { path: `/requests/${r.json['requestId']}/status`, xUser: 'laura' });
    assert.equal(statusRes.status, 200);
    assert.deepEqual(JSON.parse(statusRes.text), { id: 'P-0001', status: 'in_template', assignee: 'carla', missing: [] });
  } finally { await s.close(); }
});

test('CA-F7: an empty or whitespace body gives 400 empty_body and creates nothing', async () => {
  const s = await launch();
  try {
    for (const body of ['', '   \n\t']) {
      const r = await send(s.port, 'laura', { channel: 'chat', body });
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { kind: 'error', error: 'empty_body' });
    }
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'laura' })).text, '[]');
    assert.equal((await request(s.port, { path: '/api/simulator/sent', xUser: 'laura' })).text, '[]');
  } finally { await s.close(); }
});

test('CA-F7: invalid channel and invalid JSON give 400; over 16 KiB gives 413', async () => {
  const s = await launch();
  try {
    const channel = await send(s.port, 'laura', { channel: 'fax', body: 'hola' });
    assert.equal(channel.status, 400);
    assert.deepEqual(channel.json, { kind: 'error', error: 'invalid_channel' });
    for (const body of [{ channel: 'chat' }, { channel: 'chat', body: 5 }, { channel: 'chat', body: 'x', subject: 'a'.repeat(201) }, [], 'text']) {
      const r = await send(s.port, 'laura', body as Record<string, unknown>);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.deepEqual(r.json, { kind: 'error', error: 'invalid_json' });
    }
    const large = await send(s.port, 'laura', { channel: 'chat', body: 'x'.repeat(17 * 1024) });
    assert.equal(large.status, 413);
    assert.deepEqual(large.json, { kind: 'error', error: 'too_large' });
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'laura' })).text, '[]');
  } finally { await s.close(); }
});

test('CA-F7: a body that is not JSON gives 400 invalid_json', async () => {
  const s = await launch();
  try {
    const r = await request(s.port, { method: 'POST', path, xUser: 'laura', body: undefined });
    assert.equal(r.status, 400);
    assert.deepEqual(JSON.parse(r.text), { kind: 'error', error: 'invalid_json' });
  } finally { await s.close(); }
});

test('CA-F7: Irene (admin) does not send messages: single 404 and nothing is created', async () => {
  const s = await launchWithPermissions();
  try {
    const r = await send(s.port, 'irene', { channel: 'chat', body: T_INC });
    assert.equal(r.status, 404);
    assert.equal(r.text, NOT_FOUND);
    assert.equal((await request(s.port, { path: '/requests/P-0001/status', xUser: 'laura' })).status, 404);
  } finally { await s.close(); }
});

test('CA-F8: Laura replies in the thread and the message is associated with the same request', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const b = await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    assert.equal(b.status, 200);
    assert.equal(b.json['requestId'], a.json['requestId']);
    assert.equal(b.json['message'], 'm-2');
  } finally { await s.close(); }
});

test('CA-F8: a foreign or nonexistent repliesTo gives the same single 404 and processes nothing', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const before = (await request(s.port, { path: `/requests/${a.json['requestId']}/status`, xUser: 'laura' })).text;
    const foreign = await send(s.port, 'beto', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    const nonexistent = await send(s.port, 'beto', { channel: 'chat', body: T_RESP, repliesTo: 'm-99' });
    for (const r of [foreign, nonexistent]) {
      assert.equal(r.status, 404);
      assert.equal(r.text, NOT_FOUND);
    }
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'beto' })).text, '[]');
    assert.equal((await request(s.port, { path: '/api/simulator/sent', xUser: 'beto' })).text, '[]');
    assert.equal((await request(s.port, { path: `/requests/${a.json['requestId']}/status`, xUser: 'laura' })).text, before);
    // Laura is still the only requester: the next request is P-0002.
    const c = await send(s.port, 'laura', { channel: 'chat', body: 'Necesito un NDA con Zeta SA para evaluar compras' });
    assert.equal(c.json['requestId'], 'P-0002');
  } finally { await s.close(); }
});
