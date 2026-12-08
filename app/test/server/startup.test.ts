import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { spawnProcess, spawnPermissions, request, freePort } from './helpers.ts';

const SECRET = 'secret-startup-2d7f';
const withSecret = (env: Record<string, string | undefined>): Record<string, string | undefined> => ({ SERVICES_SECRET: SECRET, ...env });

test('#33: app arranca con PUERTO y SECRETO_SERVICIOS, imprime una sola línea exacta y escucha solo en 127.0.0.1', async () => {
  const port = await freePort();
  const permissions = await spawnPermissions(SECRET);
  const p = spawnProcess(withSecret({ PORT: String(port), PERMISSIONS_URL: `http://127.0.0.1:${permissions.port}` }));
  try {
    assert.equal(await p.line, `app listening on http://127.0.0.1:${port}\n`);
    assert.equal((await request(port, { path: '/api/my-requests', xUser: 'laura' })).text, '[]');
  } finally {
    await permissions.finish();
    const output = await p.finish();
    assert.equal(output.stdout, `app listening on http://127.0.0.1:${port}\n`);
  }
});

test('#33: sin PUERTO usa 8023 (o falla con la línea fija si está ocupado)', async () => {
  const p = spawnProcess(withSecret({ PORT: undefined }));
  const line = await p.line;
  const output = await p.finish();
  if (line === '') assert.match(output.stderr, /^app: could not listen on port 8023\n/);
  else assert.equal(line, 'app listening on http://127.0.0.1:8023\n');
});

const invalid: [string, Record<string, string | undefined>, string][] = [
  ...['abc', '70000', '', '-1', '1e3', '80 '].map((v): [string, Record<string, string | undefined>, string] => [`PUERTO «${v}»`, withSecret({ PORT: v }), 'app: invalid PORT']),
  ...['no-es-url', 'ftp://127.0.0.1:8022', 'http://other.empresa.test:8022', 'http://127.0.0.1:8022/base', 'http://u:p@127.0.0.1:8022', 'http://127.0.0.1:8022?x=1', '']
    .map((v): [string, Record<string, string | undefined>, string] => [`URL_PERMISOS «${v}»`, withSecret({ PORT: '0', PERMISSIONS_URL: v }), 'app: invalid PERMISSIONS_URL']),
  ['sin SECRETO_SERVICIOS', { PORT: '0', SERVICES_SECRET: '' }, 'app: missing SERVICES_SECRET'],
  ['SECRETO_SERVICIOS con espacio', { PORT: '0', SERVICES_SECRET: 'con espacio' }, 'app: invalid SERVICES_SECRET'],
];
for (const [name, env, line] of invalid) {
  test(`#33: ${name} termina con código 1 y la línea fija, sin el valor y sin escuchar`, async () => {
    const output = await spawnProcess(env).finish(false);
    assert.equal(output.code, 1);
    assert.equal(output.stdout, '');
    assert.equal(output.stderr, `${line}\n`);
  });
}

test('#33: si el puerto está ocupado termina con código 1 y la línea fija', async () => {
  const busy = createServer();
  await new Promise<void>((r) => busy.listen(0, '127.0.0.1', r));
  const { port } = busy.address() as AddressInfo;
  try {
    const output = await spawnProcess(withSecret({ PORT: String(port) })).finish(false);
    assert.equal(output.code, 1);
    assert.equal(output.stdout, '');
    assert.equal(output.stderr, `app: could not listen on port ${port}\n`);
  } finally { await new Promise<void>((r) => busy.close(() => r())); }
});

test('CA-F2: al reiniciar app no queda ningún pedido y no hay *.sqlite ni *.db nuevos en el repo', async () => {
  const root = new URL('../../../', import.meta.url);
  const bases = (): string[] => readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((n) => !n.split('/').includes('node_modules') && !n.startsWith('.git/') && /\.(sqlite|db)(-[a-z]+)?$/.test(n));
  const before = bases();
  const p1 = await freePort();
  // «Mis pedidos» lo decide la API de permisos: con ella arriba (real), laura ve su pedido.
  const pp = await freePort();
  const a = spawnProcess(withSecret({ PORT: String(p1), PERMISSIONS_URL: `http://127.0.0.1:${pp}` }));
  await a.line;
  const permissions = await spawnPermissions(SECRET, pp);
  const r = await request(p1, { method: 'POST', path: '/api/simulator/messages', xUser: 'laura', body: { channel: 'chat', body: 'Necesito un NDA' } });
  assert.equal(r.status, 200);
  assert.equal((await request(p1, { path: '/api/my-requests', xUser: 'laura' })).text, '["P-0001"]');
  await a.finish();
  await permissions.finish();
  const p2 = await freePort();
  const permissions2 = await spawnPermissions(SECRET);
  const b = spawnProcess(withSecret({ PORT: String(p2), PERMISSIONS_URL: `http://127.0.0.1:${permissions2.port}` }));
  try {
    await b.line;
    assert.equal((await request(p2, { path: '/api/my-requests', xUser: 'laura' })).text, '[]');
    assert.equal((await request(p2, { path: '/api/simulator/sent', xUser: 'laura' })).text, '[]');
  } finally { await b.finish(); await permissions2.finish(); }
  assert.deepEqual(bases(), before);
});
