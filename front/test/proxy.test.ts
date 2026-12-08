import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import type { ServerResponse } from 'node:http';
import { launch, request, freePort, fakeService } from './helpers.ts';
import type { Fake, Received } from './helpers.ts';

const BODY_502 = '{"error":"service unavailable"}';
const BINARY = randomBytes(4096);

// A fake app that answers with its name; /bin returns bytes with download headers. There is no other service behind the front.
async function withFake<T>(f: (port: number, app: Fake, notices: string[]) => Promise<T>): Promise<T> {
  const reply = (name: string) => (r: Received, res: ServerResponse): void => {
    if (r.path.includes('/bin')) {
      res.writeHead(200, {
        'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="contract-ñ.bin"',
        'content-length': String(BINARY.length), 'x-content-type-options': 'nosniff', 'cache-control': 'no-store',
      });
      res.end(BINARY);
      return;
    }
    res.setHeader('x-service', name);
    res.setHeader('set-cookie', ['a=1', 'b=2']);
    res.writeHead(r.path.includes('missing') ? 404 : 207, { 'content-type': 'application/json; charset=utf-8', connection: 'keep-alive' });
    res.end(JSON.stringify({ service: name, method: r.method }));
  };
  const app = await fakeService(reply('app'));
  const s = await launch(app.url);
  try {
    return await f(s.port, app, s.notices);
  } finally { await s.close(); await app.close(); }
}

const xUsers = (raw: readonly string[]): string[] => raw.flatMap((v, i) => (i % 2 === 0 && v.toLowerCase() === 'x-user' ? [raw[i + 1] ?? ''] : []));

test('#33: /api/* and /requests/* go to app with method, raw path, query and every copy of X-User; status, headers and body come back', async () => {
  await withFake(async (port, app, notices) => {
    const r = await request(port, { path: '/api/audit?requestId=P-0001&x=%2e%2e', xUser: ['irene', 'laura'] });
    assert.equal(r.status, 207);
    assert.equal(r.text, '{"service":"app","method":"GET"}');
    assert.equal(r.headers['x-service'], 'app');
    assert.deepEqual(r.headers['set-cookie'], ['a=1', 'b=2']);
    assert.equal(r.headers['content-type'], 'application/json; charset=utf-8');
    assert.deepEqual(app.received.map((x) => [x.method, x.path, xUsers(x.raw)]), [['GET', '/api/audit?requestId=P-0001&x=%2e%2e', ['irene', 'laura']]]);

    const e = await request(port, { path: '/requests/P-0001/status', xUser: 'laura' });
    assert.equal(JSON.parse(e.text).service, 'app');
    const f = await request(port, { path: '/requests/missing', xUser: 'beto' });
    assert.equal(f.status, 404, 'a 404 from the service comes back as is');
    assert.deepEqual(app.received.slice(1).map((x) => [x.path, xUsers(x.raw)]), [['/requests/P-0001/status', ['laura']], ['/requests/missing', ['beto']]]);
    assert.deepEqual(notices, []);
  });
});

test('#33: the path travels unnormalized: .., %2e and double slashes reach app unchanged', async () => {
  await withFake(async (port, app) => {
    for (const path of ['/api/../requests/P-0001', '/api/%2e%2e/x', '/api//double']) await request(port, { path, xUser: 'laura' });
    await request(port, { path: '/requests/../api/users', xUser: 'laura' });
    assert.deepEqual(app.received.map((x) => x.path), ['/api/../requests/P-0001', '/api/%2e%2e/x', '/api//double', '/requests/../api/users']);
  });
});

test('#33: the body and its content-type arrive unchanged; without X-User none is made up; other browser headers do not pass', async () => {
  await withFake(async (port, app) => {
    const body = { channel: 'chat', body: 'Necesito un NDA ñ', attachments: [{ name: 'a.txt', base64: BINARY.toString('base64') }] };
    const r = await request(port, { method: 'POST', path: '/api/simulator/messages', body });
    assert.equal(JSON.parse(r.text).method, 'POST');
    const received = app.received[0];
    assert.ok(received !== undefined);
    assert.equal(received.body.toString('utf8'), JSON.stringify(body));
    const names = received.raw.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase());
    assert.ok(names.includes('content-type') && names.includes('content-length'));
    assert.deepEqual(xUsers(received.raw), []);
    await new Promise<void>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port: port, path: '/api/x', headers: { cookie: 'session=1', authorization: 'Bearer y', 'x-other': 'z' } }, (res) => { res.resume(); res.on('end', resolve); });
      req.on('error', reject);
      req.end();
    });
    const others = app.received[1]?.raw.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase()) ?? [];
    for (const n of ['cookie', 'authorization', 'x-other']) assert.ok(!others.includes(n), n);
  });
});

test('#33: a binary download comes back byte for byte with its headers', async () => {
  await withFake(async (port) => {
    const r = await request(port, { path: '/api/attachments/P-0001/0/bin', xUser: 'carla' });
    assert.equal(r.status, 200);
    assert.ok(r.body.equals(BINARY));
    assert.equal(r.headers['content-type'], 'application/octet-stream');
    assert.equal(r.headers['content-disposition'], 'attachment; filename="contract-ñ.bin"');
    assert.equal(r.headers['content-length'], String(BINARY.length));
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  });
});

test('#33: if app refuses the connection, a fixed 502 with no details and a fixed line', async () => {
  const closed = `http://127.0.0.1:${await freePort()}`;
  const s = await launch(closed);
  try {
    for (const path of ['/api/users', '/requests/P-0001/status']) {
      const r = await request(s.port, { path, xUser: 'laura' });
      assert.equal(r.status, 502, path);
      assert.equal(r.text, BODY_502);
      assert.equal(r.headers['content-type'], 'application/json; charset=utf-8');
      assert.equal(r.headers['cache-control'], 'no-store');
    }
    assert.deepEqual(s.notices, ['front: app is not responding', 'front: app is not responding']);
  } finally { await s.close(); }
});

test('#33: if the service sends no headers in time, the same 502; if it cuts off mid-body, the response is cut', async () => {
  const hung = await fakeService((r, res) => {
    if (r.path === '/api/cut') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '1000' });
      res.write(Buffer.alloc(10));
      setTimeout(() => { res.destroy(); }, 20);
    }
  });
  const s = await launch(hung.url, 200);
  try {
    const r = await request(s.port, { path: '/api/slow', xUser: 'laura' });
    assert.equal(r.status, 502);
    assert.equal(r.text, BODY_502);
    assert.deepEqual(s.notices, ['front: app is not responding']);
    await assert.rejects(request(s.port, { path: '/api/cut', xUser: 'laura' }));
  } finally { await s.close(); await hung.close(); }
});

test('#33: if the client cuts off mid-body, the front writes no line and does not blame the service', async () => {
  const arrived = Promise.withResolvers<void>();
  const app = await fakeService((_r, res) => { res.end('{}'); });
  const s = await launch(app.url, 200);
  try {
    const sock = connect(s.port, '127.0.0.1');
    sock.on('error', () => {});
    sock.write('POST /api/simulator/messages HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ncontent-length: 100\r\n\r\nabc', () => { arrived.resolve(); });
    await arrived.promise;
    await new Promise((r) => setTimeout(r, 50));
    sock.destroy();
    await new Promise((r) => setTimeout(r, 400));   // longer than the proxy timeout
    assert.deepEqual(s.notices, []);
    assert.equal((await request(s.port, { path: '/api/x', xUser: 'laura' })).status, 200, 'the front keeps serving');
  } finally { await s.close(); await app.close(); }
});

test('#33: a chunked body reaches the service framed even with GET: no extra request slips through', async () => {
  const smuggled = 'GET /api/x-smuggled HTTP/1.1\r\nhost: x\r\nx-user: carla\r\n\r\n';
  const app = await fakeService((_r, res) => { res.end('{}'); });
  const s = await launch(app.url);
  try {
    for (const method of ['GET', 'POST']) {
      const sock = connect(s.port, '127.0.0.1');
      const response = Promise.withResolvers<string>();
      let text = '';
      sock.on('data', (t: Buffer) => { text += t.toString('latin1'); if (text.includes('\r\n\r\n')) response.resolve(text); });
      sock.on('error', response.reject);
      sock.write(`${method} /api/users HTTP/1.1\r\nhost: x\r\nx-user: laura\r\ntransfer-encoding: chunked\r\n\r\n${smuggled.length.toString(16)}\r\n${smuggled}\r\n0\r\n\r\n`);
      assert.match(await response.promise, /^HTTP\/1\.1 200 /);
      sock.destroy();
    }
    await new Promise((r) => setTimeout(r, 100));   // if something slipped through, it has arrived by now
    assert.deepEqual(app.received.map((x) => [x.method, x.path, xUsers(x.raw), x.body.toString('latin1')]), [
      ['GET', '/api/users', ['laura'], smuggled],
      ['POST', '/api/users', ['laura'], smuggled],
    ]);
  } finally { await s.close(); await app.close(); }
});
