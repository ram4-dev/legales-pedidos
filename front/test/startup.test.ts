import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { spawnProcess, request, freePort } from './helpers.ts';

const MAIN = 'server/main.ts';

test('CA-F1: el front arranca con PUERTO, imprime una sola línea exacta, sirve GET / y escucha solo en 127.0.0.1', async () => {
  const port = await freePort();
  const p = spawnProcess(MAIN, { PORT: String(port), SERVICES_SECRET: undefined });
  try {
    assert.equal(await p.lines(1), `front listening on http://127.0.0.1:${port}\n`);
    const r = await request(port, { path: '/' });
    assert.equal(r.status, 200);
    assert.match(r.text, /<html lang="es">/);
  } finally {
    const output = await p.finish();
    assert.equal(output.stdout, `front listening on http://127.0.0.1:${port}\n`);
  }
});

test('CA-F1: sin PUERTO usa 8024 en la línea de arranque (o falla con la línea fija si está ocupado)', async () => {
  const p = spawnProcess(MAIN, { PORT: undefined });
  const line = await p.lines(1);
  const output = await p.finish();
  if (line === '') assert.match(output.stderr, /^front: could not listen on port 8024\n/);
  else assert.equal(line, 'front listening on http://127.0.0.1:8024\n');
});

test('#33: sin APP_URL reenvía /api/* y /pedidos/* a 127.0.0.1:8023; URL_PERMISOS no se lee', async () => {
  const port = await freePort();
  const p = spawnProcess(MAIN, { PORT: String(port), APP_URL: undefined, PERMISSIONS_URL: 'no-es-url' });
  try {
    await p.lines(1);
    // Si esos puertos están libres el front contesta 502; si alguien escucha, contesta ese servicio. Nunca el 404 del front.
    for (const path of ['/api/users', '/requests/P-0001/status']) assert.notEqual((await request(port, { path })).text, '{"error":"not found"}');
  } finally { await p.finish(); }
});

const invalid: [string, Record<string, string>, string][] = [
  ...['abc', '70000', '', '-1', '1e3', '80 '].map((v): [string, Record<string, string>, string] => [`PUERTO «${v}»`, { PORT: v }, 'front: invalid PORT']),
  ...['no-es-url', 'http://other.empresa.test:8023', 'http://127.0.0.1:8023/api', 'http://u:p@127.0.0.1:8023', 'http://127.0.0.1:8023#x', '']
    .map((v): [string, Record<string, string>, string] => [`APP_URL «${v}»`, { PORT: '0', APP_URL: v }, 'front: invalid APP_URL']),
];
for (const [name, env, line] of invalid) {
  test(`#33: ${name} termina con código 1 y la línea fija, sin el valor y sin escuchar`, async () => {
    const output = await spawnProcess(MAIN, env).finish(null);
    assert.equal(output.code, 1);
    assert.equal(output.stdout, '');
    assert.equal(output.stderr, `${line}\n`);
  });
}

test('CA-F1: si el puerto está ocupado termina con código 1 y la línea fija', async () => {
  const busy = createServer();
  await new Promise<void>((r) => busy.listen(0, '127.0.0.1', r));
  const { port } = busy.address() as AddressInfo;
  try {
    const output = await spawnProcess(MAIN, { PORT: String(port) }).finish(null);
    assert.equal(output.code, 1);
    assert.equal(output.stdout, '');
    assert.equal(output.stderr, `front: could not listen on port ${port}\n`);
  } finally { await new Promise<void>((r) => busy.close(() => r())); }
});
