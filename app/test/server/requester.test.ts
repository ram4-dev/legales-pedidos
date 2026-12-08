import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, launch, launchWithPermissions, send, request } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';

test('CA-F4: X-User is resolved by exact id: laura gets in; Laura, LAURA, repeated and unknown give the single 404', async () => {
  const s = await launch();
  try {
    const well = await request(s.port, { path: '/api/my-requests', xUser: 'laura' });
    assert.equal(well.status, 200);
    assert.equal(well.text, '[]');
    for (const xUser of ['Laura', 'LAURA', ['laura', 'laura'], 'laura@empresa.test', 'nobody']) {
      const r = await request(s.port, { path: '/api/my-requests', xUser });
      assert.equal(r.status, 404, JSON.stringify(xUser));
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('CA-F19: my-requests returns only your own, sorted; empty for Irene, Legal and Beto', async () => {
  const s = await launch();
  try {
    await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'diego', { channel: 'chat', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
    await send(s.port, 'laura', { channel: 'chat', body: 'Necesito un NDA con Zeta SA para evaluar compras' });
    const list = async (u: string): Promise<unknown> => JSON.parse((await request(s.port, { path: '/api/my-requests', xUser: u })).text);
    assert.deepEqual(await list('laura'), ['P-0001', 'P-0003']);
    assert.deepEqual(await list('diego'), ['P-0002']);
    for (const u of ['irene', 'carla', 'beto', 'sofia']) assert.deepEqual(await list(u), [], u);
  } finally { await s.close(); }
});

test('CA-F29: Diego with the same request by email and by chat has a single ID and a single row', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'diego', { channel: 'email', subject: 'NDA Beta SRL', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
    const b = await send(s.port, 'diego', { channel: 'chat', body: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' });
    assert.equal(a.json['requestId'], b.json['requestId']);
    assert.deepEqual(JSON.parse((await request(s.port, { path: '/api/my-requests', xUser: 'diego' })).text), [a.json['requestId']]);
  } finally { await s.close(); }
});

// The access events left by the permissions API, as app's audit reads them.
async function accesses(port: number): Promise<[string, string, string][]> {
  const r = await request(port, { path: '/api/audit', xUser: 'irene' });
  assert.equal(r.status, 200);
  return (JSON.parse(r.text) as { source: string; requestId: string; action: string; who: { id?: string } }[])
    .filter((e) => e.source === 'permissions').map((e) => [e.requestId, e.who.id ?? '', e.action]);
}

test("CA-F21: Beto with Laura's ID and with P-9999 gets identical responses except Date, and each one leaves access_denied", async () => {
  const s = await launchWithPermissions();
  try {
    await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const foreign = await request(s.port, { path: '/requests/P-0001/status', xUser: 'beto' });
    const nonexistent = await request(s.port, { path: '/requests/P-9999/status', xUser: 'beto' });
    assert.equal(foreign.status, 404);
    assert.equal(foreign.status, nonexistent.status);
    assert.equal(foreign.text, nonexistent.text);
    const noDate = (c: Record<string, unknown>): Record<string, unknown> => { const { date: _, ...rest } = c; return rest; };
    assert.deepEqual(noDate(foreign.headers), noDate(nonexistent.headers));
    assert.deepEqual(await accesses(s.port), [['P-0001', 'beto', 'access_denied'], ['P-9999', 'beto', 'access_denied']]);
  } finally { await s.close(); }
});

test('CA-F19: Laura sees her request through /status and access_allowed is recorded; the admin gets 404 even if the email is theirs', async () => {
  const s = await launchWithPermissions();
  try {
    await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    assert.equal((await request(s.port, { path: '/requests/P-0001/status', xUser: 'laura' })).status, 200);
    assert.equal((await request(s.port, { path: '/requests/P-0001/status', xUser: 'irene' })).status, 404);
    assert.deepEqual((await accesses(s.port)).map(([, , a]) => a), ['access_allowed', 'access_denied']);
  } finally { await s.close(); }
});
