import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { connect, createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnProcess, request, freePort } from './helpers.ts';

const LAUNCH = 'launch.ts';

// true if something accepts connections on host:port.
const listens = (host: string, port: number): Promise<boolean> => new Promise((resolve) => {
  const s = connect({ host, port: port });
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => { resolve(false); });
});
const externalIp = Object.values(networkInterfaces()).flat().find((i) => i !== undefined && i.family === 'IPv4' && !i.internal)?.address;

test('#33: one command starts app, permissions and front; the browser sees the same routes through the front and all three listen only on 127.0.0.1', async () => {
  const [front, app, permissions] = [await freePort(), await freePort(), await freePort()];
  const p = spawnProcess(LAUNCH, { PORT: String(front), APP_PORT: String(app), PERMISSIONS_PORT: String(permissions), SERVICES_SECRET: undefined });
  let finished = false;
  try {
    const output = await p.lines(3);
    assert.deepEqual(output.split('\n').filter((l) => l !== '').sort(), [
      `app listening on http://127.0.0.1:${app}`, `front listening on http://127.0.0.1:${front}`, `permissions-api listening on http://127.0.0.1:${permissions}`,
    ]);
    assert.match(output, new RegExp(`front listening on http://127\\.0\\.0\\.1:${front}\\n$`), 'the front starts last');
    assert.equal((await request(front, { path: '/' })).status, 200);
    const m = await request(front, { method: 'POST', path: '/api/simulator/messages', xUser: 'laura', body: { channel: 'chat', body: 'Necesito un NDA' } });
    assert.equal(m.text, '{"requestId":"P-0001","message":"m-1"}');
    const status = await request(front, { path: '/requests/P-0001/status', xUser: 'laura' });
    assert.equal(status.text, '{"id":"P-0001","status":"incomplete","assignee":null,"missing":["counterparty","purpose"]}');
    assert.equal((await request(front, { path: '/requests/P-0001/status', xUser: 'beto' })).status, 404);
    const audit = JSON.parse((await request(front, { path: '/api/audit?requestId=P-0001', xUser: 'irene' })).text) as { source: string; action: string }[];
    assert.deepEqual(audit.filter((e) => e.source === 'permissions').map((e) => e.action), ['access_allowed', 'access_denied']);
    if (externalIp !== undefined) for (const port of [front, app, permissions]) assert.equal(await listens(externalIp, port), false, `${externalIp}:${port}`);
    const end = await p.finish('SIGTERM');
    finished = true;
    assert.equal(end.code, 0);
    assert.equal(end.stdout.split('\n').filter((l) => l !== '').length, 3);
    assert.doesNotMatch(end.stdout + end.stderr, /[0-9a-f]{64}/, 'the generated secret is not printed');
    for (const port of [front, app, permissions]) assert.equal(await listens('127.0.0.1', port), false, `still listening on ${port}`);
  } finally { if (!finished) await p.finish(); }
});

test('#33: if a service exits, launch stops the others and exits with code 1 and the fixed line', async () => {
  const busy = createServer();
  await new Promise<void>((r) => busy.listen(0, '127.0.0.1', r));
  const app = (busy.address() as AddressInfo).port;
  const [front, permissions] = [await freePort(), await freePort()];
  try {
    const end = await spawnProcess(LAUNCH, { PORT: String(front), APP_PORT: String(app), PERMISSIONS_PORT: String(permissions) }).finish(null);
    assert.equal(end.code, 1);
    assert.match(end.stderr, /^app: could not listen on port \d+\nlaunch: exited app\n$/);
    assert.doesNotMatch(end.stdout, /front listening/);
    assert.equal(await listens('127.0.0.1', permissions), false);
    assert.equal(await listens('127.0.0.1', front), false);
  } finally { await new Promise<void>((r) => busy.close(() => r())); }
});

test('#33: launch works from a folder with a space and ñ in the path', async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const copy = mkdtempSync(join(tmpdir(), 'path with space ñ '));
  for (const piece of ['app', 'permissions-api', 'front']) {
    for (const part of ['src', 'package.json']) cpSync(join(root, piece, part), join(copy, piece, part), { recursive: true });
    symlinkSync(join(root, piece, 'node_modules'), join(copy, piece, 'node_modules'));
  }
  cpSync(join(root, 'contract', 'src'), join(copy, 'contract', 'src'), { recursive: true });
  cpSync(join(root, 'contract', 'package.json'), join(copy, 'contract', 'package.json'));
  cpSync(join(root, 'front', 'public'), join(copy, 'front', 'public'), { recursive: true });
  const [front, app, permissions] = [await freePort(), await freePort(), await freePort()];
  const p = spawnProcess(join(copy, 'front', 'src', LAUNCH), { PORT: String(front), APP_PORT: String(app), PERMISSIONS_PORT: String(permissions), APP_URL: undefined, PERMISSIONS_URL: undefined });
  try {
    assert.match(await p.lines(3), new RegExp(`front listening on http://127\\.0\\.0\\.1:${front}\\n$`));
    assert.equal((await request(front, { path: '/' })).status, 200);
    assert.equal((await request(front, { path: '/api/users' })).status, 200);
  } finally {
    await p.finish();
    rmSync(copy, { recursive: true, force: true });
  }
});

test('#33: launch passes APP_URL to the front when it is in the environment: /api/* and /requests/* go there', async () => {
  const fake = createHttpServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ fake: req.url })); });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  const [front, app, permissions] = [await freePort(), await freePort(), await freePort()];
  const p = spawnProcess(LAUNCH, { PORT: String(front), APP_PORT: String(app), PERMISSIONS_PORT: String(permissions), APP_URL: url, PERMISSIONS_URL: url });
  try {
    await p.lines(3);
    assert.equal((await request(front, { path: '/api/users' })).text, '{"fake":"/api/users"}');
    assert.equal((await request(front, { path: '/requests/P-0001/status', xUser: 'laura' })).text, '{"fake":"/requests/P-0001/status"}');
  } finally {
    await p.finish();
    await new Promise<void>((r) => fake.close(() => r()));
  }
});
