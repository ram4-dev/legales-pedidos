import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNATURE_HEADER, EVENTS_PATH, PEOPLE_PATH, signRequest, peopleResponse } from '../../contract/src/index.ts';
import { PEOPLE } from '../src/people.ts';
import { TEST_SECRET, fictitiousDeps, launch, request, noDate } from './helpers.ts';

const BODY_404 = '{"error":"not found"}';
const PATH = EVENTS_PATH;
const now = (): number => Math.floor(Date.now() / 1000);
async function signed(path: string, o: { method?: string; t?: number; secret?: string } = {}): Promise<Record<string, string>> {
  return { [SIGNATURE_HEADER]: await signRequest(o.secret ?? TEST_SECRET, o.method ?? 'GET', path, o.t ?? now()) };
}

const closures: (() => Promise<void>)[] = [];
after(async () => { for (const c of closures) await c(); });

async function server(withInternal: boolean) {
  const d = fictitiousDeps();
  await d.log.record({ requestId: 'P-0003', user: 'ana', action: 'access_allowed' });
  await d.log.record({ requestId: 'P-0003', user: null, action: 'access_denied' });
  await d.log.record({ requestId: 'P-0004', user: 'carla', action: 'access_allowed' });
  const s = await launch(withInternal ? { ...d.deps, internal: { secret: TEST_SECRET, events: d.log } } : d.deps);
  closures.push(s.close);
  return { ...d, ...s };
}
type Received = Awaited<ReturnType<typeof request>>;
const header = (r: Received, name: string): string | undefined => r.raw.find(([n]) => n.toLowerCase() === name)?.[1];
async function reference404(port: number): Promise<Received> {
  const ref = await request(port, { path: '/requests/P-9999/status', headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.body, BODY_404);
  return ref;
}
function equalTo404(r: Received, ref: Received, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.body, ref.body, msg);
  assert.deepEqual(noDate(r.raw), noDate(ref.raw), msg);
  assert.ok(r.raw.some(([n]) => n.toLowerCase() === 'date'), msg);
}

test('CA-H17: with a valid signature, the events endpoint returns readSince as JSON with the usual headers', async () => {
  const s = await server(true);
  const before = JSON.stringify(await s.log.readSince(null));
  const r = await request(s.port, { path: PATH, headers: await signed(PATH) });
  assert.equal(r.status, 200);
  assert.equal(r.body, before);
  assert.equal(header(r, 'content-type'), 'application/json; charset=utf-8');
  assert.equal(header(r, 'content-length'), String(Buffer.byteLength(r.body)));
  assert.equal(header(r, 'cache-control'), 'no-store');
  assert.equal(JSON.stringify(await s.log.readSince(null)), before, 'reading leaves no new event');
  assert.deepEqual(s.notices, []);
});

test('CA-H17: since in the query: encoded, nothing new, empty, from another source, past the last one and repeated', async () => {
  const s = await server(true);
  const read = async (q: string): Promise<unknown> => {
    const r = await request(s.port, { path: `${PATH}${q}`, headers: await signed(`${PATH}${q}`) });
    assert.equal(r.status, 200, q);
    return JSON.parse(r.body);
  };
  const ids = (l: unknown): string[] => (l as { events: { id: string }[] }).events.map((h) => h.id);
  const encoded = await read('?since=permissions%3A1');
  assert.deepEqual(ids(encoded), ['permissions:2', 'permissions:3']);
  assert.equal((encoded as { cursor: string }).cursor, 'permissions:3');
  const noNews = await read('?since=permissions:3');
  assert.deepEqual(noNews, { kind: 'ok', events: [], cursor: 'permissions:3' });
  for (const q of ['?since=', '?since=permissions:9', '?since=intake:1']) assert.deepEqual(await read(q), { kind: 'invalid_cursor' }, q);
  assert.deepEqual(ids(await read('?since=permissions:2&since=permissions:9')), ['permissions:3']);
  assert.deepEqual(ids(await read('?other=x&since=permissions:2')), ['permissions:3']);
  assert.deepEqual(ids(await read('?other=x')), ['permissions:1', 'permissions:2', 'permissions:3']);
  assert.deepEqual(ids(await s.log.readSince(null)), ['permissions:1', 'permissions:2', 'permissions:3']);
  assert.deepEqual(s.notices, []);
});

test('CA-H17: the same signature reused for the same path within the window gives 200 again', async () => {
  const s = await server(true);
  const h = await signed(PATH);
  const a = await request(s.port, { path: PATH, headers: h });
  const b = await request(s.port, { path: PATH, headers: h });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(b.body, a.body);
  assert.deepEqual(s.notices, []);
});

test('CA-H18: with no signature, a malformed or repeated one, one from another secret, path or method, expired or from the future, the old header or a near-identical path, the endpoint gives the usual 404 with no event or notice', async () => {
  const s = await server(true);
  const ref = await reference404(s.port);
  const before = JSON.stringify(await s.log.readSince(null));
  const valid = (await signed(PATH))[SIGNATURE_HEADER] ?? '';
  const Q = `${PATH}?since=permissions%3A1`;
  const cases: readonly (readonly [string, string, string, Record<string, string | string[]> | undefined])[] = [
    ['no header', 'GET', PATH, undefined],
    ['empty header', 'GET', PATH, { [SIGNATURE_HEADER]: '' }],
    ['old header', 'GET', PATH, { 'x-secret-service': TEST_SECRET }],
    ['uppercase', 'GET', PATH, { [SIGNATURE_HEADER]: valid.toUpperCase() }],
    ['63-char f', 'GET', PATH, { [SIGNATURE_HEADER]: valid.slice(0, -1) }],
    ['repeated', 'GET', PATH, { [SIGNATURE_HEADER]: [valid, valid] }],
    ['other secret', 'GET', PATH, await signed(PATH, { secret: 'secret-incorrect' })],
    ['path signature without query sent with query', 'GET', Q, await signed(PATH)],
    ['signature with query sent without query', 'GET', PATH, await signed(Q)],
    ['signature of another path', 'GET', PATH, await signed('/internal/requests/P-0003/summary')],
    ['expired', 'GET', PATH, await signed(PATH, { t: now() - 65 })],
    ['from the future', 'GET', PATH, await signed(PATH, { t: now() + 65 })],
    ['POST with GET signature', 'POST', PATH, await signed(PATH)], ['PUT with GET signature', 'PUT', PATH, await signed(PATH)], ['DELETE with GET signature', 'DELETE', PATH, await signed(PATH)],
    ['POST with POST signature', 'POST', PATH, await signed(PATH, { method: 'POST' })], ['PUT with PUT signature', 'PUT', PATH, await signed(PATH, { method: 'PUT' })], ['DELETE with DELETE signature', 'DELETE', PATH, await signed(PATH, { method: 'DELETE' })],
    ['trailing slash', 'GET', `${PATH}/`, await signed(`${PATH}/`)], ['near-identical path', 'GET', `${PATH}x`, await signed(`${PATH}x`)],
    ['other prefix', 'GET', '/internal/permissions', await signed('/internal/permissions')],
  ];
  for (const [d, method, path, headers] of cases) {
    equalTo404(await request(s.port, { method, path, headers }), ref, d);
  }
  const head = await request(s.port, { method: 'HEAD', path: PATH, headers: await signed(PATH, { method: 'HEAD' }) });
  assert.equal(head.status, 404);
  assert.equal(head.body, '');
  assert.equal(JSON.stringify(await s.log.readSince(null)), before);
  assert.deepEqual(s.notices, []);
});

test('CA-H18: a signature from 55 s ago or 55 s ahead gives 200', async () => {
  const s = await server(true);
  for (const t of [now() - 55, now() + 55]) {
    const r = await request(s.port, { path: PATH, headers: await signed(PATH, { t }) });
    assert.equal(r.status, 200, String(t));
  }
  assert.deepEqual(s.notices, []);
});

test('CA-H21: without internal in Dependencies, the events endpoint gives the 404 even with a valid signature, and so does /requests/*', async () => {
  const s = await server(false);
  const ref = await reference404(s.port);
  const before = JSON.stringify(await s.log.readSince(null));
  equalTo404(await request(s.port, { path: PATH, headers: await signed(PATH) }), ref, 'with valid signature');
  equalTo404(await request(s.port, { path: PATH }), ref, 'no signature');
  assert.equal(JSON.stringify(await s.log.readSince(null)), before);
  equalTo404(await request(s.port, { path: '/requests/P-0003/status', headers: { 'x-user': 'ana' } }), ref, 'status');
  assert.deepEqual(s.notices, []);
});

async function serverWithLog() {
  const d = fictitiousDeps();
  const s = await launch({ ...d.deps, internal: { secret: TEST_SECRET, events: d.log } });
  closures.push(s.close);
  return { s, d };
}

test('people: with a valid signature returns the registry of people and roles, which peopleResponse validates, leaving no event', async () => {
  const { s, d } = await serverWithLog();
  const r = await request(s.port, { path: PEOPLE_PATH, headers: await signed(PEOPLE_PATH) });
  assert.equal(r.status, 200);
  assert.equal(header(r, 'cache-control'), 'no-store');
  const v = peopleResponse(JSON.parse(r.body));
  assert.ok(v !== undefined);
  assert.deepEqual(v.people, PEOPLE);
  assert.deepEqual(v.people.filter((p) => p.role === 'legal').map((p) => p.id), ['carla', 'pablo', 'julia', 'tomas']);
  const l = await d.log.readSince(null);
  assert.deepEqual(l.kind === 'ok' ? l.events : 'invalid_cursor', []);
});

test('people: no signature, signature of another path, with query, POST or no internal gives the usual 404', async () => {
  const { s } = await serverWithLog();
  const ref = await reference404(s.port);
  equalTo404(await request(s.port, { path: PEOPLE_PATH }), ref, 'no signature');
  equalTo404(await request(s.port, { path: PEOPLE_PATH, headers: await signed(EVENTS_PATH) }), ref, 'signature of another path');
  equalTo404(await request(s.port, { path: `${PEOPLE_PATH}?x=1`, headers: await signed(`${PEOPLE_PATH}?x=1`) }), ref, 'with query');
  equalTo404(await request(s.port, { method: 'POST', path: PEOPLE_PATH, headers: await signed(PEOPLE_PATH, { method: 'POST' }) }), ref, 'POST');
  const without = await launch(fictitiousDeps().deps);
  closures.push(() => without.close());
  equalTo404(await request(without.port, { path: PEOPLE_PATH, headers: await signed(PEOPLE_PATH) }), await reference404(without.port), 'no internal');
});
