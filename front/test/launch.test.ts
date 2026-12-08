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

// true si algo acepta conexiones en host:puerto.
const listens = (host: string, port: number): Promise<boolean> => new Promise((resolve) => {
  const s = connect({ host, port: port });
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => { resolve(false); });
});
const externalIp = Object.values(networkInterfaces()).flat().find((i) => i !== undefined && i.family === 'IPv4' && !i.internal)?.address;

test('#33: un comando levanta app, permisos y front; el navegador ve las mismas rutas por el front y los tres escuchan solo en 127.0.0.1', async () => {
  const [front, app, permissions] = [await freePort(), await freePort(), await freePort()];
  const p = spawnProcess(LAUNCH, { PORT: String(front), APP_PORT: String(app), PERMISSIONS_PORT: String(permissions), SERVICES_SECRET: undefined });
  let finished = false;
  try {
    const output = await p.lines(3);
    assert.deepEqual(output.split('\n').filter((l) => l !== '').sort(), [
      `app listening on http://127.0.0.1:${app}`, `front listening on http://127.0.0.1:${front}`, `permissions-api listening on http://127.0.0.1:${permissions}`,
    ]);
    assert.match(output, new RegExp(`front listening on http://127\\.0\\.0\\.1:${front}\\n$`), 'el front arranca último');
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
    assert.doesNotMatch(end.stdout + end.stderr, /[0-9a-f]{64}/, 'el secreto generado no se imprime');
    for (const port of [front, app, permissions]) assert.equal(await listens('127.0.0.1', port), false, `sigue escuchando ${port}`);
  } finally { if (!finished) await p.finish(); }
});

test('#33: si un servicio termina, levantar baja a los demás y sale con código 1 y la línea fija', async () => {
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

test('#33: levantar funciona desde una carpeta con espacio y ñ en la ruta', async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const copy = mkdtempSync(join(tmpdir(), 'ruta con espacio ñ '));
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

test('#33: levantar le pasa al front APP_URL cuando viene en el entorno: /api/* y /pedidos/* van ahí', async () => {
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
