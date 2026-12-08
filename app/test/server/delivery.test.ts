import test from 'node:test';
import assert from 'node:assert/strict';
import { USERS } from '../fake-permissions.ts';
import { T_INC, T_RESP, action, basicFlow, launch, send, request, upload } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const delivery = (port: number, user: string | undefined, id: string) =>
  request(port, user === undefined ? { path: `/api/deliveries/${id}` } : { path: `/api/deliveries/${id}`, xUser: user });

test('delivery: the requester downloads the current version of their completed request, as an attachment', async () => {
  const s = await launch();
  try {
    const id = await basicFlow(s.port);
    const r = await delivery(s.port, 'laura', id);
    assert.equal(r.status, 200);
    assert.equal(r.text, 'borrador ficticio');
    assert.equal(r.headers['content-type'], 'application/octet-stream');
    assert.equal(r.headers['content-disposition'], `attachment; filename="${id}-v1"`);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  } finally { await s.close(); }
});

test('delivery: nobody else gets it, nor the requester before completion; everyone sees the single 404', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    const id = a.json['requestId'] ?? '';
    await upload(s.port, 'carla', 'e-1', id, 'documento final');
    assert.equal((await action(s.port, 'carla', 'e-2', 'mark_ready', id)).status, 200);
    // Ready for delivery is not delivered.
    assert.equal((await delivery(s.port, 'laura', id)).text, NOT_FOUND);
    assert.equal((await action(s.port, 'carla', 'e-3', 'complete', id)).status, 200);
    assert.equal((await delivery(s.port, 'laura', id)).status, 200);
    for (const u of [...USERS.map((x) => x.id).filter((x) => x !== 'laura'), undefined]) {
      const r = await delivery(s.port, u, id);
      assert.equal(r.status, 404, String(u));
      assert.equal(r.text, NOT_FOUND);
    }
    assert.equal((await delivery(s.port, 'laura', 'P-9999')).text, NOT_FOUND);
  } finally { await s.close(); }
});
