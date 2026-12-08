import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import {
  SIGNATURE_HEADER, ACCESS_PATH, FIELDS_PATH, EVENTS_PATH, VISIBLE_PATH, QUERY_CAP, signWithBody, signRequest,
} from '../../contract/src/index.ts';
import type { RequestSummary } from '../../contract/src/index.ts';
import { readBody } from '../src/body.ts';
import { SUMMARIES, TEST_SECRET, fictitiousDeps, launch, request, noDate } from './helpers.ts';
import { decideVisible } from '../src/rules.ts';
import { personById } from '../src/people.ts';

const BODY_404 = '{"error":"not found"}';
const OUTSIDE_NOTICE = 'permissions-api: internal query outside the contract';
const now = (): number => Math.floor(Date.now() / 1000);
const toBytes = (v: unknown): Buffer => Buffer.from(JSON.stringify(v), 'utf8');

async function signedV2(path: string, body: Uint8Array, o: { method?: string; t?: number; secret?: string } = {}): Promise<Record<string, string>> {
  return { [SIGNATURE_HEADER]: await signWithBody(o.secret ?? TEST_SECRET, o.method ?? 'POST', path, body, o.t ?? now()) };
}

const closures: (() => Promise<void>)[] = [];
after(async () => { for (const c of closures) await c(); });

async function server(withInternal = true) {
  const d = fictitiousDeps();
  const s = await launch(withInternal ? { ...d.deps, internal: { secret: TEST_SECRET, events: d.log } } : d.deps);
  closures.push(s.close);
  return { ...d, ...s };
}
type Received = Awaited<ReturnType<typeof request>>;
const header = (r: Received, name: string): string | undefined => r.raw.find(([n]) => n.toLowerCase() === name)?.[1];
// The usual 404, taken from a separate server so no events are left on the one under test.
async function reference404(_port: number): Promise<Received> {
  const separate = await launch(fictitiousDeps().deps);
  closures.push(separate.close);
  const ref = await request(separate.port, { path: '/requests/P-9999/status', headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.body, BODY_404);
  return ref;
}
function equalTo404(r: Received, ref: Received, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.body, ref.body, msg);
  assert.deepEqual(noDate(r.raw), noDate(ref.raw), msg);
}
const post = async (port: number, path: string, body: Uint8Array, o: { method?: string; t?: number; secret?: string } = {}): Promise<Received> =>
  request(port, { method: 'POST', path, headers: { ...(await signedV2(path, body, o)), 'content-type': 'application/json' }, body });
const events = async (s: Awaited<ReturnType<typeof server>>): Promise<readonly unknown[]> => {
  const l = await s.log.readSince(null);
  return l.kind === 'ok' ? l.events : [];
};

const BATCH = { user: 'carla', summaries: [SUMMARIES.in_template, SUMMARIES.in_drafting] };
const ACCESS = { access: 'attachment', user: 'carla', summary: SUMMARIES.in_template };
const FIELDS = { user: 'laura', requestId: SUMMARIES.in_template.id, summary: SUMMARIES.in_template };

test('CA-U11: with a valid v2 signature, visible answers the decisions in order and access allowed or denied, with the usual headers', async () => {
  const s = await server();
  const r = await post(s.port, VISIBLE_PATH, toBytes(BATCH));
  assert.equal(r.status, 200);
  assert.equal(r.body, '{"kind":"ok","visible":[{"id":"P-0004","role":"legal_assignee","fields":["status","assignee","missing","content","attachments"]},{"id":"P-0005","role":"legal_other","fields":["status","assignee","missing"]}]}');
  assert.equal(header(r, 'content-type'), 'application/json; charset=utf-8');
  assert.equal(header(r, 'content-length'), String(Buffer.byteLength(r.body)));
  assert.equal(header(r, 'cache-control'), 'no-store');
  const u = personById('carla');
  assert.deepEqual(JSON.parse(r.body), { kind: 'ok', visible: decideVisible(u, BATCH.summaries) });
  const inverted = await post(s.port, VISIBLE_PATH, toBytes({ ...BATCH, summaries: [...BATCH.summaries].reverse() }));
  assert.deepEqual((JSON.parse(inverted.body) as { visible: { id: string }[] }).visible.map((v) => v.id), ['P-0005', 'P-0004']);
  const cases: readonly (readonly [string, 'attachment' | 'delivery', RequestSummary, string])[] = [
    ['ana', 'delivery', SUMMARIES.completed, 'allowed'], ['pablo', 'delivery', SUMMARIES.completed, 'denied'], ['carla', 'attachment', SUMMARIES.in_template, 'allowed'],
  ];
  for (const [user, access, summary, kind] of cases) {
    const a = await post(s.port, ACCESS_PATH, toBytes({ access, user, summary }));
    assert.equal(a.status, 200, user);
    assert.equal(a.body, `{"kind":"${kind}"}`, user);
    assert.equal(header(a, 'content-type'), 'application/json; charset=utf-8');
    assert.equal(header(a, 'content-length'), String(Buffer.byteLength(a.body)));
    assert.equal(header(a, 'cache-control'), 'no-store');
  }
  assert.deepEqual(s.notices, []);
});

test('CA-U12: with no signature, a v1 signature, another secret, expired, another body, another route, another method, a query or trailing slash, or without internal, the new routes give the 404 with no event or notice', async () => {
  const s = await server();
  const without = await server(false);
  const ref = await reference404(s.port);
  const body = toBytes(BATCH);
  const other = toBytes({ ...BATCH, summaries: [SUMMARIES.in_triage] });
  const T = now();
  const h = (signature: string): Record<string, string> => ({ [SIGNATURE_HEADER]: signature, 'content-type': 'application/json' });
  const cases: readonly (readonly [string, Request404])[] = [
    ['no signature', { path: VISIBLE_PATH, body }],
    ['empty signature', { path: VISIBLE_PATH, body, headers: h('') }],
    ['malformed signature', { path: VISIBLE_PATH, body, headers: h('t=1,f=zz') }],
    ['v1 signature of the same route and method', { path: VISIBLE_PATH, body, headers: h(await signRequest(TEST_SECRET, 'POST', VISIBLE_PATH, T)) }],
    ['another secret', { path: VISIBLE_PATH, body, headers: await signedV2(VISIBLE_PATH, body, { secret: 'other' }) }],
    ['expired', { path: VISIBLE_PATH, body, headers: await signedV2(VISIBLE_PATH, body, { t: T - 61 }) }],
    ['from the future', { path: VISIBLE_PATH, body, headers: await signedV2(VISIBLE_PATH, body, { t: T + 61 }) }],
    ['body altered after signing', { path: VISIBLE_PATH, body: other, headers: await signedV2(VISIBLE_PATH, body) }],
    ['valid signature of another body', { path: VISIBLE_PATH, body, headers: await signedV2(VISIBLE_PATH, other) }],
    ['signature of the other route', { path: VISIBLE_PATH, body, headers: await signedV2(ACCESS_PATH, body) }],
    ['access with the visible signature', { path: ACCESS_PATH, body: toBytes(ACCESS), headers: await signedV2(VISIBLE_PATH, toBytes(ACCESS)) }],
    ['fields without signature', { path: FIELDS_PATH, body: toBytes(FIELDS) }],
    ['fields with the access signature', { path: FIELDS_PATH, body: toBytes(FIELDS), headers: await signedV2(ACCESS_PATH, toBytes(FIELDS)) }],
    ['GET', { method: 'GET', path: VISIBLE_PATH, body, headers: await signedV2(VISIBLE_PATH, body, { method: 'GET' }) }],
    ['PUT', { method: 'PUT', path: VISIBLE_PATH, body, headers: await signedV2(VISIBLE_PATH, body, { method: 'PUT' }) }],
    ['DELETE', { method: 'DELETE', path: ACCESS_PATH, body, headers: await signedV2(ACCESS_PATH, body, { method: 'DELETE' }) }],
    ['with query', { path: `${VISIBLE_PATH}?x=1`, body, headers: await signedV2(`${VISIBLE_PATH}?x=1`, body) }],
    ['with trailing slash', { path: `${VISIBLE_PATH}/`, body, headers: await signedV2(`${VISIBLE_PATH}/`, body) }],
    ['almost the same route', { path: '/internal/permissions/visibl', body, headers: await signedV2('/internal/permissions/visibl', body) }],
    ['invalid body without signature', { path: VISIBLE_PATH, body: Buffer.from('{no es json') }],
  ];
  for (const [d, p] of cases) {
    equalTo404(await request(s.port, { method: 'POST', ...p }), ref, d);
  }
  // permissions without internal: the signature is valid and still the 404
  equalTo404(await post(without.port, VISIBLE_PATH, body), await reference404(without.port), 'without internal');
  equalTo404(await post(without.port, ACCESS_PATH, toBytes(ACCESS)), await reference404(without.port), 'without internal, access');
  equalTo404(await post(without.port, FIELDS_PATH, toBytes(FIELDS)), await reference404(without.port), 'without internal, fields');
  assert.deepEqual(await events(s), []);
  assert.deepEqual(await events(without), []);
  assert.deepEqual(s.notices, []);
  assert.deepEqual(without.notices, []);
});
type Request404 = Parameters<typeof request>[1];

test('CA-U13: a body of QUERY_CAP + 1 bytes gives the full 404 with no event; a signed one of exactly QUERY_CAP gives 200', async () => {
  const s = await server();
  const ref = await reference404(s.port);
  const large = Buffer.alloc(QUERY_CAP + 1, 0x20);
  equalTo404(await post(s.port, VISIBLE_PATH, large), ref, 'signed');
  equalTo404(await request(s.port, { method: 'POST', path: VISIBLE_PATH, body: large }), ref, 'no signature');
  equalTo404(await post(s.port, ACCESS_PATH, large), ref, 'access');
  assert.deepEqual(await events(s), []);
  assert.deepEqual(s.notices, []);
  const exact = Buffer.from(JSON.stringify(BATCH).padEnd(QUERY_CAP, ' '), 'utf8');
  assert.equal(exact.length, QUERY_CAP);
  const r = await post(s.port, VISIBLE_PATH, exact);
  assert.equal(r.status, 200);
  assert.equal((JSON.parse(r.body) as { visible: unknown[] }).visible.length, 2);
  assert.equal((await events(s)).length, 1);
});

test('CA-U13: readBody stops at the cap while reading, keeps consuming without storing and gives undefined on a stream error', async () => {
  const chunk = Buffer.alloc(600, 0x61);
  const flow = (...ts: Buffer[]): IncomingMessage => Readable.from(ts) as unknown as IncomingMessage;
  assert.deepEqual(await readBody(flow(chunk, chunk), 1200), new Uint8Array(Buffer.concat([chunk, chunk])));
  let read = 0;
  const counting = Readable.from((function* () { for (let i = 0; i < 5; i += 1) { read += 1; yield chunk; } })()) as unknown as IncomingMessage;
  assert.equal(await readBody(counting, 1000), undefined);
  assert.equal(read, 5, 'it kept reading until the end');
  assert.deepEqual(await readBody(flow(), 10), new Uint8Array(0));
  const broken = new Readable({ read() { this.destroy(new Error('x')); } }) as unknown as IncomingMessage;
  assert.equal(await readBody(broken, 100), undefined);
});

test('CA-U13: signed invalid JSON or invalid query give the 404 with no event and a single fixed notice', async () => {
  const s = await server();
  const ref = await reference404(s.port);
  const f = SUMMARIES.in_template;
  const trap = 'trap-7c2e';
  const cases: readonly (readonly [string, string, Uint8Array])[] = [
    ['invalid JSON', VISIBLE_PATH, Buffer.from(`{"user":"carla",${trap}`)],
    ['empty body', VISIBLE_PATH, Buffer.alloc(0)],
    ['repeated id', VISIBLE_PATH, toBytes({ user: 'carla', summaries: [f, f] })],
    ['invalid summary', VISIBLE_PATH, toBytes({ user: 'carla', summaries: [{ ...f, status: trap }] })],
    ['numeric user', VISIBLE_PATH, toBytes({ user: 4, summaries: [f] })],
    ['unknown access', ACCESS_PATH, toBytes({ ...ACCESS, access: trap })],
    ['access with an invalid summary', ACCESS_PATH, toBytes({ ...ACCESS, summary: { ...f, id: 4 } })],
    ['access with the visible shape', ACCESS_PATH, toBytes(BATCH)],
    ['visible with the access shape', VISIBLE_PATH, toBytes(ACCESS)],
  ];
  let expected = 0;
  for (const [d, path, body] of cases) {
    equalTo404(await post(s.port, path, body), ref, d);
    expected += 1;
    assert.equal(s.notices.length, expected, d);
    assert.equal(s.notices.at(-1), OUTSIDE_NOTICE, d);
  }
  assert.deepEqual(await events(s), []);
  for (const a of s.notices) assert.ok(!a.includes(trap) && !a.includes('P-0') && !a.includes('@'));
});

test('CA-U15: a null or unknown user gets the same response byte for byte as the admin and leaves a listing with user null and count 0; on access, denied', async () => {
  const s = await server();
  const summaries = Object.values(SUMMARIES);
  const irene = await post(s.port, VISIBLE_PATH, toBytes({ user: 'irene', summaries }));
  const nullUser = await post(s.port, VISIBLE_PATH, toBytes({ user: null, summaries }));
  const zoe = await post(s.port, VISIBLE_PATH, toBytes({ user: 'zoe', summaries }));
  assert.equal(irene.status, 200);
  assert.equal(irene.body, '{"kind":"ok","visible":[]}');
  for (const r of [nullUser, zoe]) {
    assert.equal(r.status, 200);
    assert.equal(r.body, irene.body);
    assert.deepEqual(noDate(r.raw), noDate(irene.raw));
  }
  const l = await events(s);
  assert.deepEqual(l.map((h) => (h as { user: string | null }).user), ['irene', null, null]);
  assert.ok(l.every((h) => (h as { action: string; count: number }).action === 'listing' && (h as { count: number }).count === 0));
  assert.ok(!JSON.stringify(l).includes('zoe'));
  for (const user of [null, 'zoe']) {
    const a = await post(s.port, ACCESS_PATH, toBytes({ access: 'delivery', user, summary: SUMMARIES.completed }));
    assert.equal(a.body, '{"kind":"denied"}');
  }
  const h = await events(s);
  assert.deepEqual(h.slice(3).map((x) => [(x as { action: string }).action, (x as { user: unknown }).user, (x as { requestId: string }).requestId]),
    [['access_denied', null, 'P-0008'], ['access_denied', null, 'P-0008']]);
  assert.ok(!JSON.stringify(h).includes('zoe'));
});

test('CA-U16: a batch leaves a single listing with the number of decisions, also when empty; a single query leaves an access event with its requestId; both are read through /internal/permissions/events', async () => {
  const s = await server();
  const fromLaura = { ...SUMMARIES.in_drafting, requesters: ['laura.gomez@empresa.test'] };
  const five = [SUMMARIES.received, SUMMARIES.in_template, fromLaura, SUMMARIES.in_triage, SUMMARIES.ready_for_delivery];   // laura is the requester of 3
  await post(s.port, VISIBLE_PATH, toBytes({ user: 'laura', summaries: five }));
  await post(s.port, VISIBLE_PATH, toBytes({ user: 'laura', summaries: [] }));
  await post(s.port, ACCESS_PATH, toBytes(ACCESS));
  await post(s.port, ACCESS_PATH, toBytes({ access: 'delivery', user: 'pablo', summary: SUMMARIES.completed }));
  const path = EVENTS_PATH;
  const r = await request(s.port, { path, headers: { [SIGNATURE_HEADER]: await signRequest(TEST_SECRET, 'GET', path, now()) } });
  assert.equal(r.status, 200);
  const l = JSON.parse(r.body) as { events: Record<string, unknown>[]; cursor: string };
  assert.equal(l.events.length, 4);
  assert.deepEqual(l.events.map((h) => h.id), ['permissions:1', 'permissions:2', 'permissions:3', 'permissions:4']);
  assert.deepEqual(l.events[0], { id: 'permissions:1', source: 'permissions', at: l.events[0]?.at, user: 'laura', action: 'listing', count: 3 });
  assert.equal(l.events[1]?.count, 0);
  assert.deepEqual(l.events[2], { id: 'permissions:3', source: 'permissions', at: l.events[2]?.at, requestId: 'P-0004', user: 'carla', action: 'access_allowed' });
  assert.equal(l.events[3]?.action, 'access_denied');
  assert.equal(l.events[3]?.requestId, 'P-0008');
  assert.equal(l.cursor, 'permissions:4');
});

test('the old public routes (/requests/*) no longer exist in permissions: the 404 with no event; GET /internal/permissions/events with a v2 signature also gives the 404', async () => {
  const s = await server();
  const ref = await reference404(s.port);
  equalTo404(await request(s.port, { path: '/requests/P-0003/status', headers: { 'x-user': 'ana' } }), ref, 'status');
  equalTo404(await request(s.port, { path: '/requests/P-0004', headers: { 'x-user': 'carla' } }), ref, 'request');
  assert.deepEqual(await events(s), []);
  const v2 = await signWithBody(TEST_SECRET, 'GET', EVENTS_PATH, new Uint8Array(0), now());
  equalTo404(await request(s.port, { path: EVENTS_PATH, headers: { [SIGNATURE_HEADER]: v2 } }), ref, 'v2 on events');
  const v1 = await request(s.port, { path: EVENTS_PATH, headers: { [SIGNATURE_HEADER]: await signRequest(TEST_SECRET, 'GET', EVENTS_PATH, now()) } });
  assert.equal(v1.status, 200);
});

test('fields: with a valid v2 signature it answers the fields the user sees and leaves an access event with the requestId', async () => {
  const s = await server();
  const table: readonly (readonly [unknown, string, string | null, string])[] = [
    [FIELDS, '{"kind":"ok","fields":["status","assignee","missing"]}', 'laura', 'access_allowed'],
    [{ ...FIELDS, user: 'carla' }, '{"kind":"ok","fields":["status","assignee","missing","content","attachments"]}', 'carla', 'access_allowed'],
    [{ ...FIELDS, user: 'beto' }, '{"kind":"ok","fields":[]}', 'beto', 'access_denied'],
    [{ ...FIELDS, user: 'zoe' }, '{"kind":"ok","fields":[]}', null, 'access_denied'],
    [{ ...FIELDS, user: null }, '{"kind":"ok","fields":[]}', null, 'access_denied'],
    [{ user: 'carla', requestId: 'P-9999', summary: null }, '{"kind":"ok","fields":[]}', 'carla', 'access_denied'],
  ];
  for (const [query, body] of table) {
    const r = await post(s.port, FIELDS_PATH, toBytes(query));
    assert.equal(r.status, 200, JSON.stringify(query));
    assert.equal(r.body, body, JSON.stringify(query));
  }
  const hs = await events(s) as { requestId: string; user: string | null; action: string }[];
  assert.deepEqual(hs.map((h) => [h.requestId, h.user, h.action]), table.map(([c, , u, a]) => [(c as { requestId: string }).requestId, u, a]));
  for (const h of hs) assert.deepEqual(Object.keys(h).sort(), ['action', 'at', 'id', 'requestId', 'source', 'user']);
  assert.deepEqual(s.notices, []);
});

test('fields: a summary of another request, a malformed ID or an extra key give the 404 with no event and a fixed notice', async () => {
  const s = await server();
  const ref = await reference404(s.port);
  for (const bad of [{ ...FIELDS, requestId: 'P-0099' }, { ...FIELDS, requestId: 'P-1' }, { ...FIELDS, extra: 1 }, { user: 'carla', requestId: 'P-0004' }]) {
    equalTo404(await post(s.port, FIELDS_PATH, toBytes(bad)), ref, JSON.stringify(bad));
  }
  assert.deepEqual(await events(s), []);
  assert.deepEqual(s.notices, Array(4).fill(OUTSIDE_NOTICE));
});
