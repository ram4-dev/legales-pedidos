import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ACCESS_PATH, FIELDS_PATH, VISIBLE_PATH, MAX_TIME_MS, httpDecider, httpEventSource } from '../../src/contract/index.ts';
import { start } from '../../src/server/http.ts';
import { T_INC, T_RESP, action, send, newSecret, request, fixedClock, upload } from './helpers.ts';
import type { Response } from './helpers.ts';
import { DIRECTORY } from '../fake-permissions.ts';

// Something that needs app's queue: if the operation waiting on permissions held it, this would wait up to the maximum time.
const useQueue = (port: number): Promise<Response> => request(port, { path: '/api/simulator/sent', xUser: 'laura' });

// A fake permissions API: before returning its events, it asks app for something that uses the queue.
test('#33: an operation waiting on permissions does not hold the queue: another call to app returns without waiting', async () => {
  const secret = newSecret();
  let appPort = 0;
  const summaries: { readonly call: Response; readonly ms: number }[] = [];
  const fake = createServer((req, res) => {
    void (async () => {
      if (req.url?.startsWith('/internal/permissions/events') === true) {
        const t0 = performance.now();
        const call = await useQueue(appPort);
        summaries.push({ call, ms: performance.now() - t0 });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ kind: 'ok', events: [], cursor: null }));
    })();
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  const permissionsUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  const s = await start({ people: DIRECTORY, port: 0, clock: fixedClock(), notify: () => {}, permissions: httpEventSource({ url: permissionsUrl, secret }), decider: httpDecider({ url: permissionsUrl, secret }) });
  appPort = s.port;
  try {
    assert.equal((await send(s.port, 'laura', { channel: 'chat', body: T_INC })).json['requestId'], 'P-0001');
    for (const path of ['/api/audit', '/api/metrics']) {
      const before = summaries.length;
      const t0 = performance.now();
      const r = await request(s.port, { path, xUser: 'irene' });
      const ms = performance.now() - t0;
      assert.equal(r.status, 200, path);
      assert.ok(ms < MAX_TIME_MS / 2, `${path}: ${Math.round(ms)} ms`);
      assert.equal(summaries.length, before + 1, path);
      const f = summaries.at(-1);
      assert.ok(f !== undefined && f.ms < MAX_TIME_MS / 2, `${path}: the other call took ${Math.round(f?.ms ?? 0)} ms`);
      assert.equal(f.call.status, 200, path);
    }
  } finally {
    await s.close();
    await new Promise<void>((r) => fake.close(() => r()));
  }
});

test('CA-U27: board, my requests, attachment, delivery and the request query wait on permissions without holding the queue: another call to app returns without waiting', async () => {
  const secret = newSecret();
  let appPort = 0;
  const summaries: { readonly call: Response; readonly ms: number }[] = [];
  const fake = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      void (async () => {
        const t0 = performance.now();
        const call = await useQueue(appPort);
        summaries.push({ call, ms: performance.now() - t0 });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(req.url === VISIBLE_PATH ? '{"kind":"ok","visible":[]}' : req.url === ACCESS_PATH ? '{"kind":"denied"}'
          : req.url === FIELDS_PATH ? '{"kind":"ok","fields":[]}' : '{}');
      })();
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  const permissionsUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  const s = await start({
    people: DIRECTORY,
    port: 0, clock: fixedClock(), notify: () => {}, permissions: httpEventSource({ url: permissionsUrl, secret }), decider: httpDecider({ url: permissionsUrl, secret }),
  });
  appPort = s.port;
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    assert.equal(a.json['requestId'], 'P-0001');
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    assert.equal((await upload(s.port, 'carla', 'queue-1', 'P-0001', 'draft')).status, 200);
    assert.equal((await action(s.port, 'carla', 'queue-2', 'mark_ready', 'P-0001')).status, 200);
    const screens: readonly (readonly [string, string, string])[] = [
      ['board', '/api/legal/board', 'carla'], ['my requests', '/api/my-requests', 'laura'],
      ['attachment', '/api/attachments/P-0001/0', 'carla'], ['delivery', '/api/deliveries/P-0001', 'laura'],
      ['status', '/requests/P-0001/status', 'laura'], ['request', '/requests/P-0001', 'carla'],
    ];
    for (const [name, path, u] of screens) {
      const before = summaries.length;
      const t0 = performance.now();
      const r = await request(s.port, { path, xUser: u });
      const ms = performance.now() - t0;
      assert.ok(r.status === 200 || r.status === 404, name);
      assert.ok(ms < MAX_TIME_MS / 2, `${name}: ${Math.round(ms)} ms`);
      assert.equal(summaries.length, before + 1, name);
      const f = summaries.at(-1);
      assert.ok(f !== undefined && f.ms < MAX_TIME_MS / 2, `${name}: the other call took ${Math.round(f?.ms ?? 0)} ms`);
      assert.equal(f.call.status, 200, name);
    }
  } finally {
    await s.close();
    await new Promise<void>((r) => fake.close(() => r()));
  }
});
