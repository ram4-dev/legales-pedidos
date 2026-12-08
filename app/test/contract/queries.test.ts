import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  ACCESSES, DECIDER_NOTICE, SIGNATURE_HEADER, SUMMARIES, ACCESS_RESULTS, ACCESS_PATH, FIELDS_PATH, VISIBLE_PATH, QUERY_CAP, accessQuery, fieldQuery, visibleQuery,
  httpDecider, signWithBody, signRequest, permissionsEventRead, callInternal, accessResponse, fieldResponse, visibleResponse, verifySignature,
  verifySignatureWithBody,
} from '../../src/contract/index.ts';
import type {
  Access, AccessQuery, VisibleQuery, VisibleDecision, PermissionsDecider, RequestSummary, AccessResponse, VisibleResponse, AccessResult,
  SignatureVerification,
} from '../../src/contract/index.ts';

const SECRET = 'secret-e2e-4b9d';
const T0 = 1765100000;
const PATH_V = '/internal/permissions/visible';
const PATH_A = '/internal/permissions/access';
const toBytes = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const BODY_0 = toBytes({ user: 'carla', summaries: [{ id: 'P-0004' }] });
const reference = (secret: string, path: string, t: number, body: Uint8Array, method = 'POST'): string =>
  `t=${t},f=${createHmac('sha256', secret).update(`v2\n${method}\n${path}\n${t}\n${createHash('sha256').update(body).digest('hex')}`).digest('hex')}`;

const AT = '2026-12-01T09:00:00.000Z';
const LISTING = { id: 'permissions:1', source: 'permissions', at: AT, user: 'carla', action: 'listing', count: 3 };
const ACCESS = { id: 'permissions:2', source: 'permissions', at: AT, requestId: 'P-0004', user: null, action: 'access_denied' };
const read = (...events: readonly unknown[]): unknown => ({ kind: 'ok', events, cursor: 'permissions:2' });

test('CA-U10: permissionsEventRead accepts a listing with exactly six keys and rejects a listing with requestId, without count or with an invalid count, and an access with count', () => {
  const ok = read(LISTING, ACCESS, { ...LISTING, id: 'permissions:3', user: null, count: 0 });
  assert.deepEqual(permissionsEventRead(ok), ok);
  const rejected: readonly (readonly [string, unknown])[] = [
    ['listing with requestId', { ...LISTING, requestId: 'P-0004' }],
    ['listing without count and with requestId', { id: LISTING.id, source: 'permissions', at: AT, user: 'carla', action: 'listing', requestId: 'P-0004' }],
    ['listing without count', { id: LISTING.id, source: 'permissions', at: AT, user: 'carla', action: 'listing' }],
    ['negative count', { ...LISTING, count: -1 }],
    ['decimal count', { ...LISTING, count: 1.5 }],
    ['text count', { ...LISTING, count: '3' }],
    ['unsafe count', { ...LISTING, count: Number.MAX_SAFE_INTEGER + 1 }],
    ['seventh key', { ...LISTING, body: 'TRAP' }],
    ['access with count', { ...ACCESS, count: 1 }],
    ['access with count instead of requestId', { id: ACCESS.id, source: 'permissions', at: AT, user: null, action: 'access_denied', count: 1 }],
    ['access without requestId', { id: ACCESS.id, source: 'permissions', at: AT, user: null, action: 'access_denied', extra: 1 }],
    ['listing with numeric user', { ...LISTING, user: 4 }],
  ];
  for (const [d, h] of rejected) assert.equal(permissionsEventRead(read(LISTING, h)), undefined, d);
});

test('CA-U7: signWithBody gives t=<t>,f=<hex> equal to createHmac over v2, method, path, t and the body SHA-256, and rejects with an empty secret', async () => {
  assert.equal(await signWithBody(SECRET, 'POST', PATH_V, BODY_0, T0), reference(SECRET, PATH_V, T0, BODY_0));
  assert.equal(await signWithBody(SECRET, 'POST', PATH_A, new Uint8Array(0), T0), reference(SECRET, PATH_A, T0, new Uint8Array(0)));
  const now = Math.floor(Date.now() / 1000);
  const f = await signWithBody(SECRET, 'POST', PATH_V, BODY_0);
  assert.ok([now - 1, now, now + 1].some((t) => f === reference(SECRET, PATH_V, t, BODY_0)));
  await assert.rejects(signWithBody('', 'POST', PATH_V, BODY_0, T0));
});

test('CA-U7: verifySignatureWithBody accepts only the same method, path, body and secret within ±60 s and gives invalid without rejecting in any other case', async () => {
  const F = reference(SECRET, PATH_V, T0, BODY_0);
  const f = F.split('f=')[1] ?? '';
  const altered = Uint8Array.from(BODY_0);
  altered[3] = (altered[3] ?? 0) ^ 1;
  const otherRequest = toBytes({ user: 'carla', summaries: [{ id: 'P-0005' }] });
  const v1 = await signRequest(SECRET, 'POST', PATH_V, T0);
  const table: readonly (readonly [string, unknown, string, string, Uint8Array, number, string, SignatureVerification])[] = [
    ['valid at t', F, 'POST', PATH_V, BODY_0, T0, SECRET, 'valid'],
    ['valid at t + 60', F, 'POST', PATH_V, BODY_0, T0 + 60, SECRET, 'valid'],
    ['valid at t - 60', F, 'POST', PATH_V, BODY_0, T0 - 60, SECRET, 'valid'],
    ['body altered in one byte', F, 'POST', PATH_V, altered, T0, SECRET, 'invalid'],
    ['body of another query', F, 'POST', PATH_V, otherRequest, T0, SECRET, 'invalid'],
    ['empty body', F, 'POST', PATH_V, new Uint8Array(0), T0, SECRET, 'invalid'],
    ['GET method', F, 'GET', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['PUT method', F, 'PUT', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['the other path', F, 'POST', PATH_A, BODY_0, T0, SECRET, 'invalid'],
    ['path with query', F, 'POST', `${PATH_V}?x=1`, BODY_0, T0, SECRET, 'invalid'],
    ['path with trailing slash', F, 'POST', `${PATH_V}/`, BODY_0, T0, SECRET, 'invalid'],
    ['now = t + 61', F, 'POST', PATH_V, BODY_0, T0 + 61, SECRET, 'invalid'],
    ['now = t - 61', F, 'POST', PATH_V, BODY_0, T0 - 61, SECRET, 'invalid'],
    ['other secret', F, 'POST', PATH_V, BODY_0, T0, 'other-secret', 'invalid'],
    ['empty secret', F, 'POST', PATH_V, BODY_0, T0, '', 'invalid'],
    ['undefined', undefined, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['list', [F], 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['empty', '', 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['trailing space', `${F} `, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['uppercase f', `t=${T0},f=${f.toUpperCase()}`, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['f of 63', `t=${T0},f=${f.slice(0, -1)}`, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['t changed with the same f', `t=${T0 + 1},f=${f}`, 'POST', PATH_V, BODY_0, T0 + 1, SECRET, 'invalid'],
    ['v1 signature of the same path and method', v1, 'POST', PATH_V, BODY_0, Number(v1.split(',')[0]?.slice(2)), SECRET, 'invalid'],
  ];
  for (const [d, value, method, path, body, now, secret, expected] of table) {
    assert.equal(await verifySignatureWithBody(value, secret, method, path, body, now), expected, d);
  }
});

test('CA-U7: a v1 signature is not valid as v2 nor a v2 as v1, and verifySignatureWithBody uses crypto.subtle.verify', async () => {
  const v1 = await signRequest(SECRET, 'POST', PATH_V, T0);
  const v2 = await signWithBody(SECRET, 'POST', PATH_V, BODY_0, T0);
  assert.equal(await verifySignature(v1, SECRET, 'POST', PATH_V, T0), 'valid');
  assert.equal(await verifySignature(v2, SECRET, 'POST', PATH_V, T0), 'invalid');
  assert.equal(await verifySignatureWithBody(v2, SECRET, 'POST', PATH_V, BODY_0, T0), 'valid');
  assert.equal(await verifySignatureWithBody(v1, SECRET, 'POST', PATH_V, BODY_0, T0), 'invalid');
  const source = readFileSync(new URL('../../../contract/src/services.ts', import.meta.url), 'utf8');
  const i = source.indexOf('export async function verifySignatureWithBody');
  assert.notEqual(i, -1);
  const body = source.slice(i, source.indexOf('\n}\n', i));
  assert.ok(body.includes('crypto.subtle.verify('));
  for (const forbidden of ['crypto.subtle.sign(', 'hex(', '.includes(', 'timingSafeEqual']) assert.ok(!body.includes(forbidden), forbidden);
});

type Handler = (req: IncomingMessage, res: ServerResponse, body: Buffer) => void;
interface Received {
  readonly method: string; readonly url: string; readonly type: string | undefined; readonly body: Buffer;
  readonly verification: SignatureVerification; readonly raw: readonly string[];
}
async function withServer(m: Handler, f: (url: string, received: Received[]) => Promise<void>): Promise<void> {
  const received: Received[] = [];
  const s: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const signature = req.headers[SIGNATURE_HEADER];
      void verifySignatureWithBody(signature, SECRET, req.method ?? '', req.url ?? '', body).then((verification) => {
        received.push({ method: req.method ?? '', url: req.url ?? '', type: req.headers['content-type'], body, verification, raw: req.rawHeaders });
        m(req, res, body);
      });
    });
  });
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  try { await f(url, received); } finally { await new Promise<void>((r) => { s.close(() => { r(); }); s.closeAllConnections(); }); }
}
const reply = (status: number, body: string): Handler => (_q, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body); };

test('CA-U8: callInternal with a body sends a POST JSON signed v2 over the bytes a real node:http receives, also with ñ and é, and classifies failures like the GET', async () => {
  const query = { user: 'carla', note: 'ñandú café él', summaries: [{ id: 'P-0004' }] };
  await withServer(reply(200, '{"kind":"ok"}'), async (url, received) => {
    assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_V, query), { kind: 'ok', body: { kind: 'ok' } });
    assert.equal(received.length, 1);
    const r = received[0];
    assert.equal(r?.method, 'POST');
    assert.equal(r?.url, PATH_V);
    assert.equal(r?.type, 'application/json');
    assert.equal(r?.verification, 'valid');
    assert.deepEqual(r?.body, Buffer.from(JSON.stringify(query), 'utf8'));
    assert.ok(r?.body.includes(Buffer.from('ñ', 'utf8')));
    const seen = `${r?.raw.join('\n')}\n${r?.url}`.toLowerCase();
    assert.ok(!seen.includes(SECRET));
    assert.equal(r?.raw.filter((h) => h.toLowerCase() === SIGNATURE_HEADER).length, 1);
  });
  // a single query with a falsy body still counts as having a body
  await withServer(reply(200, '{}'), async (url, received) => {
    assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_A, null), { kind: 'ok', body: {} });
    assert.equal(received[0]?.method, 'POST');
    assert.equal(received[0]?.body.toString('utf8'), 'null');
    assert.equal(received[0]?.verification, 'valid');
  });
  const closed = await new Promise<string>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; s.close(() => { res(u); }); });
  });
  assert.deepEqual(await callInternal({ url: closed, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'no_response' });
  const slow: readonly (readonly [string, Handler])[] = [
    ['silence', () => { /* never answers */ }],
    ['hanging body', (_q, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); }],
  ];
  for (const [d, m] of slow) {
    await withServer(m, async (url) => {
      assert.deepEqual(await callInternal({ url, secret: SECRET, timeMs: 200 }, PATH_V, query), { kind: 'failure', failure: 'timed_out' }, d);
    });
  }
  for (const status of [404, 500]) {
    await withServer(reply(status, '{}'), async (url) => {
      assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'rejected' }, String(status));
    });
  }
  await withServer(reply(200, 'not json'), async (url) => {
    assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'outside_contract' });
  });
  await withServer(reply(200, '{}'), async (url, received) => {
    assert.deepEqual(await callInternal({ url, secret: '' }, PATH_V, query), { kind: 'failure', failure: 'rejected' });
    assert.deepEqual(received, []);
  });
  await withServer(reply(200, '{}'), async (destination, inDestination) => {
    await withServer((_q, res) => { res.writeHead(307, { location: `${destination}/stolen` }); res.end(); }, async (source, inSource) => {
      assert.deepEqual(await callInternal({ url: source, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'no_response' });
      assert.equal(inSource.length, 1);
      assert.deepEqual(inDestination, []);
    });
  });
});

test('CA-U4: the contract exports the new internal paths, the cap, the decider notice, ACCESSES and ACCESS_RESULTS', () => {
  assert.equal(VISIBLE_PATH, '/internal/permissions/visible');
  assert.equal(ACCESS_PATH, '/internal/permissions/access');
  assert.equal(FIELDS_PATH, '/internal/permissions/fields');
  assert.equal(QUERY_CAP, 1048576);
  assert.equal(DECIDER_NOTICE, 'app: permissions did not decide, denying');
  assert.deepEqual(ACCESSES, ['attachment', 'delivery']);
  assert.deepEqual(ACCESS_RESULTS, ['allowed', 'denied']);
});

test('CA-U4: queries, responses and PermissionsDecider are type unions without boolean (typecheck)', async () => {
  const f: RequestSummary = SUMMARIES.in_template;
  const cv: VisibleQuery = { user: null, summaries: [f] };
  const ca: AccessQuery = { access: 'delivery', user: 'ana', summary: f };
  const rv: VisibleResponse = { kind: 'ok', visible: [{ id: 'P-0004', role: 'requester', fields: ['status'] } satisfies VisibleDecision] };
  const ra: AccessResponse = { kind: 'allowed' };
  const a: Access = 'attachment';
  const r: AccessResult = 'denied';
  // @ts-expect-error 'other' is not an Access
  const bad: Access = 'other';
  // @ts-expect-error 'maybe' is not a kind of AccessResponse
  const bad2: AccessResponse = { kind: 'maybe' };
  const decider: PermissionsDecider = { visible: async () => [], access: async () => 'denied', fields: async () => [] };
  assert.deepEqual([cv.summaries.length, ca.access, rv.kind, ra.kind, a, r, bad, bad2.kind], [1, 'delivery', 'ok', 'allowed', 'attachment', 'denied', 'other', 'maybe']);
  assert.deepEqual(await decider.visible(null, []), []);
  const source = [readFileSync(new URL('../../../contract/src/services.ts', import.meta.url), 'utf8'), readFileSync(new URL('../../src/contract/permissions-client.ts', import.meta.url), 'utf8')].join('\n');
  assert.ok(!/\bboolean\b|\bany\b/.test(source));
});

const QUERY_V = { user: 'carla', summaries: [SUMMARIES.in_template, SUMMARIES.in_drafting] };
const QUERY_A = { access: 'attachment', user: 'carla', summary: SUMMARIES.in_template };

test('CA-U5: visibleQuery and accessQuery copy the valid query without extra keys and give undefined for any invalid piece or a repeated id', () => {
  const trap = 'content-trap-7c2e';
  const withExtra = {
    user: 'carla', extra: trap,
    summaries: [{ ...SUMMARIES.in_template, content: trap }, { ...SUMMARIES.in_drafting, attachments: [trap] }],
  };
  const v = visibleQuery(withExtra);
  assert.deepEqual(v, QUERY_V);
  assert.ok(!JSON.stringify(v).includes(trap));
  assert.notEqual(v?.summaries[0], SUMMARIES.in_template);
  assert.deepEqual(visibleQuery({ user: null, summaries: [] }), { user: null, summaries: [] });
  const a = accessQuery({ ...QUERY_A, extra: trap, summary: { ...SUMMARIES.in_template, content: trap } });
  assert.deepEqual(a, QUERY_A);
  assert.ok(!JSON.stringify(a).includes(trap));
  assert.deepEqual(accessQuery({ ...QUERY_A, access: 'delivery', user: null }), { ...QUERY_A, access: 'delivery', user: null });

  const f = SUMMARIES.in_template;
  const batch = (c: Record<string, unknown>): unknown => ({ ...QUERY_V, ...c });
  const badV: readonly (readonly [string, unknown])[] = [
    ['not an object', 'text'], ['null', null], ['list', []], ['no user', { summaries: [] }], ['numeric user', batch({ user: 4 })],
    ['undefined user', batch({ user: undefined })], ['no summaries', { user: null }], ['summaries is not a list', batch({ summaries: {} })],
    ['summary is not an object', batch({ summaries: [3] })], ['summary without id', batch({ summaries: [{ ...f, id: undefined }] })], ['numeric id', batch({ summaries: [{ ...f, id: 4 }] })],
    ['unknown status', batch({ summaries: [{ ...f, status: 'invented' }] })], ['numeric assignee', batch({ summaries: [{ ...f, assignee: 4 }] })],
    ['missing with unknown field', batch({ summaries: [{ ...f, missing: ['zzz'] }] })], ['requesters with a number', batch({ summaries: [{ ...f, requesters: [4] }] })],
    ['repeated id', batch({ summaries: [f, { ...SUMMARIES.in_drafting, id: f.id }] })], ['the same summary twice', batch({ summaries: [f, f] })],
    ['empty id', batch({ summaries: [{ ...f, id: '' }] })], ['malformed id', batch({ summaries: [{ ...f, id: 'request-4' }] })],
    ['id with three digits', batch({ summaries: [{ ...f, id: 'P-004' }] })], ['lowercase id', batch({ summaries: [{ ...f, id: 'p-0004' }] })],
  ];
  for (const [d, e] of badV) assert.equal(visibleQuery(e), undefined, d);
  const single = (c: Record<string, unknown>): unknown => ({ ...QUERY_A, ...c });
  const badA: readonly (readonly [string, unknown])[] = [
    ['not an object', 3], ['no access', { user: null, summary: f }], ['unknown access', single({ access: 'remove' })], ['numeric access', single({ access: 1 })],
    ['numeric user', single({ user: 4 })], ['no user', { access: 'attachment', summary: f }], ['no summary', { access: 'attachment', user: null }],
    ['invalid summary', single({ summary: { ...f, status: 'x' } })], ['summary without id', single({ summary: { ...f, id: undefined } })], ['summary is a list', single({ summary: [f] })],
    ['summary with empty id', single({ summary: { ...f, id: '' } })], ['summary with malformed id', single({ summary: { ...f, id: 'P-1' } })],
  ];
  for (const [d, e] of badA) assert.equal(accessQuery(e), undefined, d);
});

test('CA-U6: visibleResponse requires exact keys, requested ids without repeats, and a valid role and valid non-empty fields', () => {
  const requested = [SUMMARIES.in_template, SUMMARIES.in_drafting];
  const D4 = { id: 'P-0004', role: 'legal_assignee', fields: ['status', 'assignee'] };
  const D5 = { id: 'P-0005', role: 'legal_other', fields: ['status'] };
  const ok = visibleResponse({ kind: 'ok', visible: [D4, D5] }, requested);
  assert.deepEqual(ok, { kind: 'ok', visible: [D4, D5] });
  assert.deepEqual(visibleResponse({ kind: 'ok', visible: [] }, requested), { kind: 'ok', visible: [] });
  assert.deepEqual(visibleResponse({ kind: 'ok', visible: [D5] }, requested), { kind: 'ok', visible: [D5] });
  const copied = visibleResponse({ kind: 'ok', visible: [D4] }, requested);
  assert.notEqual(copied?.visible[0], D4);
  const withIt = (...v: unknown[]): unknown => ({ kind: 'ok', visible: v });
  const bad: readonly (readonly [string, unknown])[] = [
    ['not an object', null], ['text', 'ok'], ['other kind', { kind: 'no', visible: [] }], ['no visible', { kind: 'ok' }], ['visible is not a list', { kind: 'ok', visible: {} }],
    ['extra key', { kind: 'ok', visible: [], extra: 1 }], ['element is not an object', withIt(3)], ['element with extra key', withIt({ ...D4, summary: SUMMARIES.in_template })],
    ['element without fields', withIt({ id: 'P-0004', role: 'legal_other' })], ['id not requested', withIt({ ...D4, id: 'P-0099' })], ['numeric id', withIt({ ...D4, id: 4 })],
    ['repeated id', withIt(D4, { ...D5, id: 'P-0004' })], ['same element twice', withIt(D4, D4)], ['role other_employee', withIt({ ...D4, role: 'other_employee' })],
    ['unknown role', withIt({ ...D4, role: 'admin' })], ['empty fields', withIt({ ...D4, fields: [] })], ['fields is not a list', withIt({ ...D4, fields: 'status' })],
    ['unknown field', withIt({ ...D4, fields: ['status', 'secret'] })], ['repeated field', withIt({ ...D4, fields: ['status', 'status'] })], ['numeric field', withIt({ ...D4, fields: [1] })],
  ];
  for (const [d, e] of bad) assert.equal(visibleResponse(e, requested), undefined, d);
});

test('CA-U6: accessResponse accepts only allowed or denied, without extra keys', () => {
  assert.deepEqual(accessResponse({ kind: 'allowed' }), { kind: 'allowed' });
  assert.deepEqual(accessResponse({ kind: 'denied' }), { kind: 'denied' });
  const bad: readonly unknown[] = [
    null, 'allowed', [], {}, { kind: 'ok' }, { kind: 'ALLOWED' }, { kind: 1 }, { kind: 'allowed', extra: 1 }, { kind: 'allowed', visible: [] },
    { kind: ['allowed'] }, { kind: true },
  ];
  for (const m of bad) assert.equal(accessResponse(m), undefined, JSON.stringify(m));
});

test('CA-U9: httpDecider asks by POST and returns what it validated; on every failure and every out-of-contract response it denies with DECIDER_NOTICE without URL, secret or IDs', async () => {
  const summaries = [SUMMARIES.in_template, SUMMARIES.in_drafting];
  const D4 = { id: 'P-0004', role: 'legal_assignee', fields: ['status', 'assignee', 'missing', 'content', 'attachments'] };
  await withServer(
    (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.url === VISIBLE_PATH ? JSON.stringify({ kind: 'ok', visible: [D4] }) : '{"kind":"allowed"}'); },
    async (url, received) => {
      const notices: string[] = [];
      const d = httpDecider({ url, secret: SECRET }, (l) => notices.push(l));
      assert.deepEqual(await d.visible('carla', summaries), [D4]);
      assert.equal(await d.access('attachment', 'carla', { ...SUMMARIES.in_template, content: 'trap' } as RequestSummary), 'allowed');
      assert.deepEqual(notices, []);
      assert.deepEqual(received.map((r) => [r.method, r.url, r.verification]), [['POST', VISIBLE_PATH, 'valid'], ['POST', ACCESS_PATH, 'valid']]);
      assert.deepEqual(JSON.parse(received[0]?.body.toString('utf8') ?? ''), { user: 'carla', summaries });
      assert.deepEqual(JSON.parse(received[1]?.body.toString('utf8') ?? ''), { access: 'attachment', user: 'carla', summary: SUMMARIES.in_template });
    },
  );
  const closed = await new Promise<string>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; s.close(() => { res(u); }); });
  });
  const modes: readonly (readonly [string, string | undefined, Handler | undefined])[] = [
    ['closed port', closed, undefined],
    ['silence', undefined, () => { /* never answers */ }],
    ['404', undefined, reply(404, '{}')],
    ['500', undefined, reply(500, '{}')],
    ['not JSON', undefined, reply(200, 'not json')],
    ['response of the other query', undefined, reply(200, '{"kind":"ok","visible":[]}')],
    ['ok kind with extra key', undefined, reply(200, '{"kind":"ok","visible":[],"x":1}')],
    ['id not requested', undefined, reply(200, JSON.stringify({ kind: 'ok', visible: [{ ...D4, id: 'P-0099' }] }))],
    ['allowed with extra key', undefined, reply(200, '{"kind":"allowed","x":1}')],
    ['unknown kind', undefined, reply(200, '{"kind":"maybe"}')],
  ];
  for (const [name, fixedUrl, m] of modes) {
    const test = async (url: string): Promise<void> => {
      const notices: string[] = [];
      const d = httpDecider({ url, secret: SECRET, timeMs: 200 }, (l) => notices.push(l));
      const v = await d.visible('carla', summaries);
      const a = await d.access('delivery', 'ana', SUMMARIES.completed);
      // the "other query" response is valid for visible; what matters is that access denies
      if (name !== 'response of the other query') assert.deepEqual(v, [], name);
      assert.equal(a, 'denied', name);
      // one line per denied query: two, unless the visible response is valid (only access denies)
      assert.deepEqual(notices, name === 'response of the other query' ? [DECIDER_NOTICE] : [DECIDER_NOTICE, DECIDER_NOTICE], name);
      for (const l of notices) for (const forbidden of [url, SECRET, 't=', 'P-0', '@']) assert.ok(!l.includes(forbidden), `${name}: ${forbidden}`);
    };
    if (fixedUrl !== undefined) await test(fixedUrl);
    else await withServer(m ?? (() => undefined), async (url) => { await test(url); });
  }
  const without: PermissionsDecider = httpDecider({ url: closed, secret: SECRET });
  assert.deepEqual(await without.visible(null, []), []);
  assert.equal(await without.access('attachment', null, SUMMARIES.received), 'denied');
  assert.equal(await httpDecider({ url: closed, secret: '' }).access('attachment', 'carla', SUMMARIES.received), 'denied');
});

test('fieldQuery copies user, requestId and summary (or null) without extra keys, and gives undefined for any invalid piece or a summary of another request', () => {
  const f = SUMMARIES.in_template;
  assert.deepEqual(fieldQuery({ user: 'carla', requestId: f.id, summary: { ...f, content: 'trap' } }), { user: 'carla', requestId: f.id, summary: f });
  assert.deepEqual(fieldQuery({ user: null, requestId: 'P-9999', summary: null }), { user: null, requestId: 'P-9999', summary: null });
  const bad: readonly unknown[] = [
    null, [], 'x', {}, { user: 'carla', requestId: f.id }, { user: 'carla', requestId: f.id, summary: null, extra: 1 },
    { user: 3, requestId: f.id, summary: null }, { user: 'carla', requestId: 'P-1', summary: null }, { user: 'carla', requestId: 'p-0004', summary: null },
    { user: 'carla', requestId: 'P-0099', summary: f }, { user: 'carla', requestId: f.id, summary: { ...f, status: 'invented' } },
    { user: 'carla', requestId: f.id, summary: 3 },
  ];
  for (const m of bad) assert.equal(fieldQuery(m), undefined, JSON.stringify(m));
});

test('fieldResponse accepts valid fields without repeats, also empty, and nothing else', () => {
  assert.deepEqual(fieldResponse({ kind: 'ok', fields: ['status', 'missing'] }), { kind: 'ok', fields: ['status', 'missing'] });
  assert.deepEqual(fieldResponse({ kind: 'ok', fields: [] }), { kind: 'ok', fields: [] });
  const bad: readonly unknown[] = [
    null, {}, { kind: 'ok' }, { kind: 'allowed' }, { kind: 'ok', fields: ['status'], x: 1 }, { kind: 'ok', fields: ['invented'] },
    { kind: 'ok', fields: ['status', 'status'] }, { kind: 'ok', fields: 'status' },
  ];
  for (const m of bad) assert.equal(fieldResponse(m), undefined, JSON.stringify(m));
});

test('httpDecider.fields asks by signed POST with the summary key by key (or null) and denies with [] and DECIDER_NOTICE on failure or out-of-contract response', async () => {
  await withServer(
    (_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"kind":"ok","fields":["status","assignee","missing"]}'); },
    async (url, received) => {
      const notices: string[] = [];
      const d = httpDecider({ url, secret: SECRET }, (l) => notices.push(l));
      assert.deepEqual(await d.fields('laura', 'P-0004', { ...SUMMARIES.in_template, content: 'trap' } as RequestSummary), ['status', 'assignee', 'missing']);
      assert.deepEqual(await d.fields(null, 'P-9999', undefined), ['status', 'assignee', 'missing']);
      assert.deepEqual(notices, []);
      assert.deepEqual(received.map((r) => [r.method, r.url, r.verification]), [['POST', FIELDS_PATH, 'valid'], ['POST', FIELDS_PATH, 'valid']]);
      assert.deepEqual(JSON.parse(received[0]?.body.toString('utf8') ?? ''), { user: 'laura', requestId: 'P-0004', summary: SUMMARIES.in_template });
      assert.deepEqual(JSON.parse(received[1]?.body.toString('utf8') ?? ''), { user: null, requestId: 'P-9999', summary: null });
    },
  );
  for (const m of [reply(500, '{}'), reply(200, 'not json'), reply(200, '{"kind":"allowed"}'), reply(200, '{"kind":"ok","fields":["x"]}')]) {
    await withServer(m, async (url) => {
      const notices: string[] = [];
      assert.deepEqual(await httpDecider({ url, secret: SECRET, timeMs: 200 }, (l) => notices.push(l)).fields('carla', 'P-0004', SUMMARIES.in_template), []);
      assert.deepEqual(notices, [DECIDER_NOTICE]);
    });
  }
});
