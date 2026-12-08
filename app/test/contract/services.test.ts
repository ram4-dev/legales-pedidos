import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import {
  SIGNATURE_HEADER, SIGNATURE_WINDOW_S, SECRET_ENV, MAX_TIME_MS, EVENTS_PATH, VISIBLE_PATH, ACCESS_PATH, FIELDS_PATH, eventsPath,
  permissionsEventRead, callInternal, httpEventSource, signRequest, verifySignature,
} from '../../src/contract/index.ts';
import type { SignatureVerification, EventSource, PermissionsEvent } from '../../src/contract/index.ts';

const SECRET = 'secret-e2e-4b9d';
const TRAP = 'content-trap-7f3a';

const EVENT: PermissionsEvent = { id: 'permissions:1', source: 'permissions', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0004', user: 'carla', action: 'access_allowed' };

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
interface Received { readonly url: string; readonly signature: string | string[] | undefined; readonly verification: SignatureVerification; readonly raw: readonly string[] }
interface RunningServer { readonly url: string; readonly port: number; readonly received: Received[]; close(): Promise<void> }

async function server(handler: Handler): Promise<RunningServer> {
  const received: RunningServer['received'] = [];
  const s: Server = createServer((req, res) => {
    const signature = req.headers[SIGNATURE_HEADER];
    void verifySignature(signature, SECRET, req.method ?? '', req.url ?? '').then((verification) => {
      received.push({ url: req.url ?? '', signature, verification, raw: req.rawHeaders });
      handler(req, res);
    });
  });
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const port = (s.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`, port, received,
    close: () => new Promise<void>((r) => { s.close(() => { r(); }); s.closeAllConnections(); }),
  };
}

const json = (status: number, body: unknown): Handler => (_req, res) => {
  const t = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(t);
};

async function withServer(m: Handler, f: (s: RunningServer) => Promise<void>): Promise<void> {
  const s = await server(m);
  try { await f(s); } finally { await s.close(); }
}

async function closedPort(): Promise<string> {
  const s = await server(json(200, {}));
  const url = s.url;
  await s.close();
  return url;
}

test('CA-H1: services.ts exports the signature header, the window, the variable, the max time and the internal permissions paths, with the cursor encoded', () => {
  assert.equal(SIGNATURE_HEADER, 'x-service-signature');
  assert.equal(SIGNATURE_WINDOW_S, 60);
  assert.equal(SECRET_ENV, 'SERVICES_SECRET');
  assert.equal(MAX_TIME_MS, 2000);
  assert.deepEqual([VISIBLE_PATH, ACCESS_PATH, FIELDS_PATH], ['/internal/permissions/visible', '/internal/permissions/access', '/internal/permissions/fields']);
  assert.equal(EVENTS_PATH, '/internal/permissions/events');
  assert.equal(eventsPath(null), EVENTS_PATH);
  assert.equal(eventsPath('permissions:3'), '/internal/permissions/events?since=permissions%3A3');
});

test('CA-H2: a 404 from the other service is rejected, never a response', async () => {
  await withServer(json(404, { error: 'not found' }), async (s) => {
    assert.deepEqual(await callInternal({ url: s.url, secret: SECRET }, EVENTS_PATH), { kind: 'failure', failure: 'rejected' });
  });
});

test('CA-H5: permissionsEventRead accepts ok and invalid_cursor and rejects events with another shape or an extra key', () => {
  assert.deepEqual(permissionsEventRead({ kind: 'invalid_cursor' }), { kind: 'invalid_cursor' });
  const ok = { kind: 'ok', events: [EVENT, { ...EVENT, id: 'permissions:2', user: null, action: 'access_denied' }], cursor: 'permissions:2' };
  const r = permissionsEventRead(ok);
  assert.deepEqual(r, ok);
  assert.notEqual(r?.kind === 'ok' ? r.events[0] : undefined, EVENT);
  assert.deepEqual(permissionsEventRead({ kind: 'ok', events: [], cursor: null }), { kind: 'ok', events: [], cursor: null });
  const withIt = (c: Record<string, unknown>): unknown => ({ kind: 'ok', events: [{ ...EVENT, ...c }], cursor: 'permissions:1' });
  const cases: readonly (readonly [string, unknown])[] = [
    ['not an object', null], ['unknown kind', { kind: 'x' }], ['events is not a list', { kind: 'ok', events: {}, cursor: null }],
    ['numeric cursor', { kind: 'ok', events: [], cursor: 3 }], ['missing cursor', { kind: 'ok', events: [] }],
    ['seventh key', withIt({ body: TRAP })], ['a key is missing', { kind: 'ok', events: [{ id: 'permissions:1', source: 'permissions', at: EVENT.at, requestId: 'P-1', user: null }], cursor: null }],
    ['id from another source', withIt({ id: 'intake:1' })], ['malformed id', withIt({ id: 'permissions:0' })], ['numeric id', withIt({ id: 1 })],
    ['different source', withIt({ source: 'manager' })], ['at is not a date', withIt({ at: 'yesterday' })], ['numeric at', withIt({ at: 5 })],
    ['numeric requestId', withIt({ requestId: 4 })], ['empty requestId', withIt({ requestId: '' })], ['malformed requestId', withIt({ requestId: 'P-1' })], ['numeric user', withIt({ user: 4 })], ['unknown action', withIt({ action: 'deleted' })],
    ['event is not an object', { kind: 'ok', events: ['x'], cursor: null }],
  ];
  for (const [d, e] of cases) assert.equal(permissionsEventRead(e), undefined, d);
});

test('CA-H6: callInternal sends a signed GET and classifies closed port, silence, hanging body, 404, 500, invalid JSON and empty secret without rejecting', async () => {
  await withServer(json(200, { to: 1 }), async (s) => {
    assert.deepEqual(await callInternal({ url: s.url, secret: SECRET }, '/x?y=1'), { kind: 'ok', body: { to: 1 } });
    assert.equal(s.received.length, 1);
    assert.equal(s.received[0]?.url, '/x?y=1');
    assert.equal(s.received[0]?.verification, 'valid');
    assert.equal(s.received[0]?.raw.filter((h) => h.toLowerCase() === SIGNATURE_HEADER).length, 1);
  });
  assert.deepEqual(await callInternal({ url: await closedPort(), secret: SECRET }, '/x'), { kind: 'failure', failure: 'no_response' });
  const slow: readonly (readonly [string, Handler])[] = [
    ['silence', () => { /* never answers */ }],
    ['hanging body', (_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); }],
  ];
  for (const [d, m] of slow) {
    await withServer(m, async (s) => {
      const ini = Date.now();
      assert.deepEqual(await callInternal({ url: s.url, secret: SECRET, timeMs: 200 }, '/x'), { kind: 'failure', failure: 'timed_out' }, d);
      assert.ok(Date.now() - ini < 1500, d);
    });
  }
  for (const status of [404, 500]) {
    await withServer(json(status, { error: 'x' }), async (s) => {
      assert.deepEqual(await callInternal({ url: s.url, secret: SECRET }, '/x'), { kind: 'failure', failure: 'rejected' }, String(status));
    });
  }
  await withServer((_req, res) => { res.writeHead(200); res.end('not json'); }, async (s) => {
    assert.deepEqual(await callInternal({ url: s.url, secret: SECRET }, '/x'), { kind: 'failure', failure: 'outside_contract' });
  });
  await withServer(json(200, {}), async (s) => {
    assert.deepEqual(await callInternal({ url: s.url, secret: '' }, '/x'), { kind: 'failure', failure: 'rejected' });
    assert.deepEqual(s.received, []);
  });
});

test('CA-H7: callInternal does not follow a 302 and the second server receives nothing', async () => {
  await withServer(json(200, { kind: 'not_exists' }), async (destination) => {
    await withServer((_req, res) => { res.writeHead(302, { location: `${destination.url}/stolen` }); res.end(); }, async (source) => {
      assert.deepEqual(await callInternal({ url: source.url, secret: SECRET }, '/x'), { kind: 'failure', failure: 'no_response' });
      assert.equal(source.received.length, 1);
      assert.deepEqual(destination.received, []);
    });
  });
});

test('CA-H8: httpEventSource asks for events with the cursor in the query, returns the validated read and rejects with permissions: <failure>', async () => {
  const read = { kind: 'ok', events: [EVENT], cursor: 'permissions:1' };
  await withServer(json(200, read), async (s) => {
    const f = httpEventSource({ url: s.url, secret: SECRET });
    assert.deepEqual(await f.readSince(null), read);
    assert.deepEqual(await f.readSince('permissions:2'), read);
    assert.deepEqual(s.received.map((r) => [r.url, r.verification]), [
      ['/internal/permissions/events', 'valid'],
      ['/internal/permissions/events?since=permissions%3A2', 'valid'],
    ]);
  });
  await withServer(json(200, read), async (s) => {
    assert.deepEqual(await httpEventSource({ url: `${s.url}/`, secret: SECRET }).readSince(null), read);
    assert.deepEqual(s.received.map((r) => [r.url, r.verification]), [['/internal/permissions/events', 'valid']]);
  });
  await withServer(json(200, { kind: 'invalid_cursor' }), async (s) => {
    assert.deepEqual(await httpEventSource({ url: s.url, secret: SECRET }).readSince('permissions:9'), { kind: 'invalid_cursor' });
  });
  const f = (url: string, timeMs?: number): EventSource<PermissionsEvent> => httpEventSource(timeMs === undefined ? { url, secret: SECRET } : { url, secret: SECRET, timeMs });
  await assert.rejects(f(await closedPort()).readSince(null), { message: 'permissions: no_response' });
  await withServer(() => { /* silence */ }, async (s) => {
    await assert.rejects(f(s.url, 200).readSince(null), { message: 'permissions: timed_out' });
  });
  await withServer(json(404, { error: 'not found' }), async (s) => {
    await assert.rejects(f(s.url).readSince(null), { message: 'permissions: rejected' });
  });
  await withServer(json(200, { kind: 'ok', events: [{ ...EVENT, body: TRAP }], cursor: null }), async (s) => {
    await assert.rejects(f(s.url).readSince(null), { message: 'permissions: outside_contract' });
  });
});

test('CA-H8: httpEventSource satisfies EventSource<PermissionsEvent> (typecheck)', () => {
  const source: EventSource<PermissionsEvent> = httpEventSource({ url: 'http://127.0.0.1:1', secret: SECRET });
  assert.equal(typeof source.readSince, 'function');
});

test('CA-H20: neither the callInternal failure nor the httpEventSource error contains the secret, the signature or the URL', async () => {
  const destinations: RunningServer[] = [];
  const urls: string[] = [await closedPort()];
  const handlers: Handler[] = [json(404, {}), json(500, {}), (_q, r) => { r.writeHead(200); r.end('x'); }, () => { /* silence */ }];
  const outputs: string[] = [];
  try {
    for (const m of handlers) { const s = await server(m); destinations.push(s); urls.push(s.url); }
    for (const url of urls) {
      const d = { url, secret: SECRET, timeMs: 200 };
      const l = await callInternal(d, EVENTS_PATH);
      const e = await httpEventSource(d).readSince(null).then(() => 'no error', (x: unknown) => (x instanceof Error ? x.message : String(x)));
      for (const output of [JSON.stringify(l), e]) {
        assert.ok(!output.includes(SECRET), output);
        assert.ok(!output.includes(url), output);
        assert.ok(!output.includes('127.0.0.1'), output);
        outputs.push(output);
      }
    }
    const signatures = destinations.flatMap((s) => s.received.map((r) => (typeof r.signature === 'string' ? r.signature : '')));
    assert.ok(signatures.length > 0);
    for (const signature of signatures) {
      assert.notEqual(signature, '');
      const f = signature.split('f=')[1] ?? '';
      for (const output of outputs) assert.ok(!output.includes(signature) && !output.includes(f), output);
    }
  } finally {
    await Promise.all(destinations.map((s) => s.close()));
  }
});

const T0 = 1765100000;
const PATH_0 = '/internal/requests/P-0004/summary';
const SIGNATURE_0 = 't=1765100000,f=f2be1fca2c30598596327ca02ccc760a73501feada01638425768a1a5512d22d';

test('CA-H25: signRequest gives t=<t>,f=<hex> equal to createHmac over v1, method, path and t, without the secret, and rejects with an empty secret', async () => {
  assert.equal(await signRequest(SECRET, 'GET', PATH_0, T0), SIGNATURE_0);
  const expected = createHmac('sha256', SECRET).update(`v1\nGET\n${PATH_0}\n${T0}`).digest('hex');
  assert.equal(SIGNATURE_0, `t=${T0},f=${expected}`);
  assert.ok(!SIGNATURE_0.includes(SECRET));
  const now = await signRequest(SECRET, 'GET', PATH_0);
  const t = Number(/^t=(\d+),f=[0-9a-f]{64}$/.exec(now)?.[1]);
  assert.ok(Math.abs(t - Math.floor(Date.now() / 1000)) <= 1);
  await assert.rejects(signRequest('', 'GET', '/x', 1));
});

test('CA-H26: verifySignature accepts only the exact format of the same request within ±60 s and gives invalid without rejecting in any other case', async () => {
  const f = SIGNATURE_0.split('f=')[1] ?? '';
  const table: readonly (readonly [string, unknown, string, string, number, string, SignatureVerification])[] = [
    ['valid at t', SIGNATURE_0, 'GET', PATH_0, T0, SECRET, 'valid'],
    ['valid at t + 60', SIGNATURE_0, 'GET', PATH_0, T0 + 60, SECRET, 'valid'],
    ['valid at t - 60', SIGNATURE_0, 'GET', PATH_0, T0 - 60, SECRET, 'valid'],
    ['undefined', undefined, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['empty', '', 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['list', [SIGNATURE_0], 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['repeated', `${SIGNATURE_0}, ${SIGNATURE_0}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['leading space', ` ${SIGNATURE_0}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['trailing space', `${SIGNATURE_0} `, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['all uppercase', SIGNATURE_0.toUpperCase(), 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['uppercase f', `t=${T0},f=${f.toUpperCase()}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['order f,t', `f=${f},t=${T0}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['extra field', `${SIGNATURE_0},x=1`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['negative t', `t=-${T0},f=${f}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['t decimal', `t=${T0}.0,f=${f}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['scientific t', `t=1.7651e9,f=${f}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['t with leading zeros', `t=0${T0},f=${f}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['t with 13 digits', `t=1765100000000,f=${f}`, 'GET', PATH_0, 1765100000000, SECRET, 'invalid'],
    ['f of 63', `t=${T0},f=${f.slice(0, -1)}`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['f of 65', `t=${T0},f=${f}0`, 'GET', PATH_0, T0, SECRET, 'invalid'],
    ['other method', SIGNATURE_0, 'HEAD', PATH_0, T0, SECRET, 'invalid'],
    ['other path', SIGNATURE_0, 'GET', '/internal/requests/P-0004/detail', T0, SECRET, 'invalid'],
    ['same path with query', SIGNATURE_0, 'GET', `${PATH_0}?x=1`, T0, SECRET, 'invalid'],
    ['t changed with the same f', `t=${T0 + 1},f=${f}`, 'GET', PATH_0, T0 + 1, SECRET, 'invalid'],
    ['other secret', SIGNATURE_0, 'GET', PATH_0, T0, 'other-secret', 'invalid'],
    ['now = t + 61', SIGNATURE_0, 'GET', PATH_0, T0 + 61, SECRET, 'invalid'],
    ['now = t - 61', SIGNATURE_0, 'GET', PATH_0, T0 - 61, SECRET, 'invalid'],
    ['empty secret', SIGNATURE_0, 'GET', PATH_0, T0, '', 'invalid'],
  ];
  for (const [d, value, method, path, now, secret, expected] of table) {
    assert.equal(await verifySignature(value, secret, method, path, now), expected, d);
  }
});

test('CA-H27: callInternal signs the path exactly as it reaches req.url, also with encoded slashes, non-ASCII, query and ..', async () => {
  await withServer(json(200, {}), async (s) => {
    const paths = ['/internal/requests/P-0004/summary', '/internal/requests/a%2Fb/summary', `/internal/requests/${encodeURIComponent('ñ x')}/detail`, eventsPath('permissions:3'), '/internal/requests/../summary', `${EVENTS_PATH}?`, `${EVENTS_PATH}?#f`];
    for (const r of paths) assert.deepEqual(await callInternal({ url: s.url, secret: SECRET }, r), { kind: 'ok', body: {} }, r);
    assert.deepEqual(s.received.map((r) => r.verification), paths.map(() => 'valid'));
    assert.equal(s.received[4]?.url, '/internal/summary');
    assert.equal(s.received[5]?.url, `${EVENTS_PATH}?`);   // empty query: the ? travels and must be signed
  });
});

test('CA-H28: callInternal and httpEventSource do not send the secret in any header or in the URL, and the contract does not mention x-secret-service', async () => {
  await withServer(json(200, { kind: 'invalid_cursor' }), async (s) => {
    await callInternal({ url: s.url, secret: SECRET }, EVENTS_PATH);
    await httpEventSource({ url: s.url, secret: SECRET }).readSince('permissions:2');
    assert.equal(s.received.length, 2);
    for (const r of s.received) {
      const seen = `${r.raw.join('\n')}\n${r.url}`.toLowerCase();
      assert.ok(!seen.includes(SECRET), seen);
      assert.ok(!seen.includes('x-secret-service'), seen);
    }
  });
  for (const dir of [new URL('../../src/contract/', import.meta.url), new URL('../../../contract/src/', import.meta.url)]) {
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
      const t = readFileSync(new URL(name, dir), 'utf8');
      assert.ok(!t.includes('x-secret-service') && !t.includes('SECRET_HEADER'), name);
    }
  }
});

test('CA-H19: verifySignature uses crypto.subtle.verify and never computes the expected signature to compare it by hand', () => {
  const source = readFileSync(new URL('../../../contract/src/services.ts', import.meta.url), 'utf8');
  const i = source.indexOf('export async function verifySignature');
  assert.notEqual(i, -1);
  const body = source.slice(i, source.indexOf('\n}\n', i));
  assert.ok(body.includes('crypto.subtle.verify('));
  for (const forbidden of ['crypto.subtle.sign(', 'hex(', '.includes(']) assert.ok(!body.includes(forbidden), forbidden);
});

test('CA-H19: the Node version compares HMAC in constant time (24.15 or later on 24, or 26 or later)', () => {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  assert.ok(major >= 26 || (major === 24 && minor >= 15), 'HMAC subtle.verify compares with memcmp on this Node version; use 26 or later');
});
