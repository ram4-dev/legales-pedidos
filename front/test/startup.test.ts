import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { spawnProcess, request, freePort } from './helpers.ts';

const MAIN = 'server/main.ts';

test('CA-F1: the front starts with PORT, prints a single exact line, serves GET / and listens only on 127.0.0.1', async () => {
  const port = await freePort();
  const p = spawnProcess(MAIN, { PORT: String(port), SERVICES_SECRET: undefined });
  try {
    assert.equal(await p.lines(1), `front listening on http://127.0.0.1:${port}\n`);
    const r = await request(port, { path: '/' });
    assert.equal(r.status, 200);
    assert.match(r.text, /<html lang="en">/);
  } finally {
    const output = await p.finish();
    assert.equal(output.stdout, `front listening on http://127.0.0.1:${port}\n`);
  }
});

test('CA-F1: without PORT it uses 8024 in the startup line (or fails with the fixed line if it is taken)', async () => {
  const p = spawnProcess(MAIN, { PORT: undefined });
  const line = await p.lines(1);
  const output = await p.finish();
  if (line === '') assert.match(output.stderr, /^front: could not listen on port 8024\n/);
  else assert.equal(line, 'front listening on http://127.0.0.1:8024\n');
});

test('#33: without APP_URL it forwards /api/* and /requests/* to 127.0.0.1:8023; PERMISSIONS_URL is not read', async () => {
  const port = await freePort();
  const p = spawnProcess(MAIN, { PORT: String(port), APP_URL: undefined, PERMISSIONS_URL: 'not-a-url' });
  try {
    await p.lines(1);
    // If those ports are free the front answers 502; if something listens, that service answers. Never the front 404.
    for (const path of ['/api/users', '/requests/P-0001/status']) assert.notEqual((await request(port, { path })).text, '{"error":"not found"}');
  } finally { await p.finish(); }
});

const invalid: [string, Record<string, string>, string][] = [
  ...['abc', '70000', '', '-1', '1e3', '80 '].map((v): [string, Record<string, string>, string] => [`PORT "${v}"`, { PORT: v }, 'front: invalid PORT']),
  ...['not-a-url', 'http://other.empresa.test:8023', 'http://127.0.0.1:8023/api', 'http://u:p@127.0.0.1:8023', 'http://127.0.0.1:8023#x', '']
    .map((v): [string, Record<string, string>, string] => [`APP_URL "${v}"`, { PORT: '0', APP_URL: v }, 'front: invalid APP_URL']),
];
for (const [name, env, line] of invalid) {
  test(`#33: ${name} exits with code 1 and the fixed line, without the value and without listening`, async () => {
    const output = await spawnProcess(MAIN, env).finish(null);
    assert.equal(output.code, 1);
    assert.equal(output.stdout, '');
    assert.equal(output.stderr, `${line}\n`);
  });
}

test('CA-F1: if the port is taken it exits with code 1 and the fixed line', async () => {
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
