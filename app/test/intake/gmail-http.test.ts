import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGmailClient, GmailError, MAX_TIME_MS } from '../../src/intake/sources/gmail-http.ts';
import type { GmailErrorCode, HttpDependencies } from '../../src/intake/sources/gmail-http.ts';
import { ExpiredHistory } from '../../src/intake/sources/gmail.ts';

const ID = 'test-client-id', SECRET = 'not-real-test-secret', REFRESH = 'not-real-test-refresh';
const ACCESS = 'not-real-test-access';
const CRED = { clientId: ID, clientSecret: SECRET, refreshToken: REFRESH };
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SUBJECT = 'Asunto: NDA con Acme Logística S.A.';

interface Request { method: string; url: string; headers: Headers; body: string; signal: AbortSignal | undefined }
type Step = Response | Error | (() => Response);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status: status, headers: { 'content-type': 'application/json' } });
const token = () => json(200, { access_token: ACCESS, expires_in: 3599, token_type: 'Bearer' });
const reasonBody = (status: number, reason: string) =>
  json(status, { error: { code: status, message: `${SUBJECT} ${SECRET}`, errors: [{ reason, message: SUBJECT }] } });

// Fake fetch: returns step n and records each request.
function script(steps: Step[]): { fetch: typeof fetch; requests: Request[] } {
  const requests: Request[] = [];
  const f: typeof fetch = async (entry, init) => {
    requests.push({
      method: init?.method ?? 'GET',
      url: String(entry),
      headers: new Headers(init?.headers),
      body: init?.body === undefined || init.body === null ? '' : String(init.body),
      signal: init?.signal ?? undefined,
    });
    const step = steps.shift();
    if (step === undefined) throw new Error('script exhausted');
    if (step instanceof Error) throw step;
    return typeof step === 'function' ? step() : step;
  };
  return { fetch: f, requests };
}

function build(steps: Step[], extra: HttpDependencies = {}) {
  const g = script(steps);
  const waits: { ms: number; signal: AbortSignal | undefined }[] = [];
  const client = createGmailClient(CRED, {
    fetch: g.fetch,
    wait: async (ms, signal) => { waits.push({ ms, signal }); },
    random: () => 0,
    ...extra,
  });
  return { client, requests: g.requests, waits, ms: () => waits.map((e) => e.ms) };
}

async function failure(p: Promise<unknown>, code: GmailErrorCode, message?: string): Promise<GmailError> {
  let error: GmailError | undefined;
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof GmailError, `expected GmailError, got ${String(e)}`);
    assert.equal(e.code, code);
    if (message !== undefined) assert.equal(e.message, message);
    error = e;
    return true;
  });
  assert.ok(error !== undefined);
  return error;
}

test('CA-G17: builds the requests to Gmail and the token endpoint, reuses the access token and does not pass on the snippet', async () => {
  const { client, requests } = build([
    token(),
    json(200, { emailAddress: 'legales@empresa.test', historyId: '1005' }),
    json(200, {
      history: [
        { id: '1001', messagesAdded: [{ message: { id: 'm1', threadId: 'm1', labelIds: ['INBOX'] } }] },
        { id: '1002', labelsAdded: [{ message: { id: 'm2', labelIds: ['INBOX', 'UNREAD'] }, labelIds: ['INBOX'] }] },
        { id: '1003', labelsAdded: [{ message: { id: 'm3', labelIds: ['STARRED'] }, labelIds: ['STARRED'] }] },
      ],
      historyId: '1005',
      nextPageToken: 'p3',
    }),
    json(200, { messages: [{ id: 'r2', threadId: 'r2' }, { id: 'r1', threadId: 'r1' }], nextPageToken: 'more', resultSizeEstimate: 2 }),
    json(200, { id: 'a/b', threadId: 'a/b', labelIds: ['INBOX'], snippet: SUBJECT, sizeEstimate: 10, raw: 'RnJvbTogeA' }),
  ]);

  assert.equal(await client.currentHistoryId(), '1005');
  assert.deepEqual(await client.history('1000', 'p2'), { ids: ['m1', 'm2'], historyId: '1005', next: 'p3' });
  assert.deepEqual(await client.recent(500), { ids: ['r2', 'r1'], hasMore: true });
  const m = await client.rawMessage('a/b');
  assert.deepEqual(m, { id: 'a/b', labelIds: ['INBOX'], raw: 'RnJvbTogeA' });
  assert.deepEqual(Object.keys(m ?? {}).sort(), ['id', 'labelIds', 'raw']);

  const [exchange, profile, history, list, message] = requests;
  assert.equal(requests.length, 5);
  assert.equal(requests.filter((p) => p.url === URL_TOKEN).length, 1);
  assert.equal(exchange?.method, 'POST');
  assert.equal(exchange?.url, URL_TOKEN);
  const body = new URLSearchParams(exchange?.body);
  assert.equal(body.get('grant_type'), 'refresh_token');
  assert.equal(body.get('client_id'), ID);
  assert.equal(body.get('client_secret'), SECRET);
  assert.equal(body.get('refresh_token'), REFRESH);

  for (const p of [profile, history, list, message]) {
    assert.equal(p?.method, 'GET');
    assert.equal(p?.headers.get('authorization'), `Bearer ${ACCESS}`);
    assert.ok(!p?.url.includes(ACCESS));
  }
  assert.equal(profile?.url, `${API}/profile`);

  const h = new URL(history?.url ?? '');
  assert.equal(`${h.origin}${h.pathname}`, `${API}/history`);
  assert.equal(h.searchParams.get('startHistoryId'), '1000');
  assert.equal(h.searchParams.get('labelId'), 'INBOX');
  assert.deepEqual(h.searchParams.getAll('historyTypes'), ['messageAdded', 'labelAdded']);
  assert.equal(h.searchParams.get('maxResults'), '500');
  assert.equal(h.searchParams.get('pageToken'), 'p2');

  const l = new URL(list?.url ?? '');
  assert.equal(`${l.origin}${l.pathname}`, `${API}/messages`);
  assert.equal(l.searchParams.get('labelIds'), 'INBOX');
  assert.equal(l.searchParams.get('maxResults'), '500');

  assert.equal(message?.url, `${API}/messages/a%2Fb?format=raw`);
});

test('CA-G17: without pageToken or nextPageToken there is no next and no hasMore', async () => {
  const { client, requests } = build([
    token(),
    json(200, { historyId: '1000' }),
    json(200, { resultSizeEstimate: 0 }),
  ]);
  assert.deepEqual(await client.history('1000'), { ids: [], historyId: '1000' });
  assert.deepEqual(await client.recent(3), { ids: [], hasMore: false });
  assert.equal(new URL(requests[1]?.url ?? '').searchParams.has('pageToken'), false);
  assert.equal(new URL(requests[2]?.url ?? '').searchParams.get('maxResults'), '3');
});

test('CA-G18: 429, 5xx, rate-limit 403 and network errors are retried with 1, 2, 4 and 8 s backoff plus jitter, up to 5 attempts', async () => {
  const profile = () => json(200, { historyId: '1005' });

  const a = build([token(), json(429, {}), json(503, {}), profile()]);
  assert.equal(await a.client.currentHistoryId(), '1005');
  assert.deepEqual(a.ms(), [1000, 2000]);

  for (const status of [500, 502, 504]) {
    const r = build([token(), json(status, {}), profile()]);
    assert.equal(await r.client.currentHistoryId(), '1005');
    assert.deepEqual(r.ms(), [1000], `HTTP ${status}`);
  }

  const b = build([token(), ...Array.from({ length: 5 }, () => json(500, { error: { message: SUBJECT } })), profile()]);
  await failure(b.client.currentHistoryId(), 'quota_or_server', 'Gmail: quota_or_server (HTTP 500)');
  assert.deepEqual(b.ms(), [1000, 2000, 4000, 8000]);
  assert.equal(b.requests.length, 6);

  const c = build([token(), json(429, {}), profile()], { random: () => 0.5 });
  await c.client.currentHistoryId();
  assert.deepEqual(c.ms(), [1500]);

  const d = build([token(), ...Array.from({ length: 5 }, () => new TypeError('fetch failed'))]);
  await failure(d.client.currentHistoryId(), 'network', 'Gmail: network');
  assert.deepEqual(d.ms(), [1000, 2000, 4000, 8000]);

  const e = build([token(), new DOMException('time', 'TimeoutError'), profile()]);
  assert.equal(await e.client.currentHistoryId(), '1005');
  assert.deepEqual(e.ms(), [1000]);
  const e5 = build([token(), ...Array.from({ length: 5 }, () => new DOMException('time', 'TimeoutError'))]);
  await failure(e5.client.currentHistoryId(), 'network', 'Gmail: network');

  for (const reason of ['rateLimitExceeded', 'userRateLimitExceeded']) {
    const f = build([token(), reasonBody(403, reason), profile()]);
    assert.equal(await f.client.currentHistoryId(), '1005');
    assert.deepEqual(f.ms(), [1000], reason);
  }

  const g = build([json(503, {}), token(), profile()]);
  assert.equal(await g.client.currentHistoryId(), '1005');
  assert.deepEqual(g.ms(), [1000]);
  assert.deepEqual(g.requests.map((p) => p.url), [URL_TOKEN, URL_TOKEN, `${API}/profile`]);

  const h = build([token(), json(500, {}), json(200, { historyId: '1005' })], { attempts: 1 });
  await failure(h.client.currentHistoryId(), 'quota_or_server');
  assert.deepEqual(h.ms(), []);
});

test('CA-G18: the maximum time per request is 30 s', () => {
  assert.equal(MAX_TIME_MS, 30_000);
});

test('CA-G18: each request has its own maximum time, which expires as a network error without aborting the process signal', async () => {
  // Hung fetch: it only ends when its signal aborts. The guard (ms) keeps the test from hanging if there is no maximum time.
  const hung = (signals: AbortSignal[]): typeof fetch => async (_entry, init) => {
    const s = init?.signal ?? undefined;
    if (s === undefined || s === null) throw new Error('request without signal');
    signals.push(s);
    return new Promise<Response>((ok, bad) => {
      const saves = setTimeout(() => ok(token()), 500);
      s.addEventListener('abort', () => { clearTimeout(saves); bad(s.reason); }, { once: true });
    });
  };

  const noSignal: AbortSignal[] = [];
  const a = createGmailClient(CRED, { fetch: hung(noSignal), wait: async () => {}, attempts: 1, maxTime: 5 });
  await failure(a.currentHistoryId(), 'network', 'Gmail: network');
  assert.equal(noSignal.length, 1);
  assert.equal(noSignal[0]?.aborted, true);
  assert.equal((noSignal[0]?.reason as Error).name, 'TimeoutError');

  const process = new AbortController();
  const withSignal: AbortSignal[] = [];
  const b = createGmailClient(CRED, {
    fetch: hung(withSignal), wait: async () => {}, attempts: 2, maxTime: 5, signal: process.signal,
  });
  await failure(b.currentHistoryId(), 'network', 'Gmail: network');
  assert.equal(withSignal.length, 2, 'the expired time is retried');
  for (const s of withSignal) {
    assert.notEqual(s, process.signal);
    assert.equal(s.aborted, true);
    assert.equal((s.reason as Error).name, 'TimeoutError');
  }
  assert.notEqual(withSignal[0], withSignal[1], 'each attempt has its own time');
  assert.equal(process.signal.aborted, false);
});

test('CA-G18: an aborted signal stops without retrying', async () => {
  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  const a = build([token()], { signal: alreadyAborted.signal });
  await assert.rejects(a.client.currentHistoryId(), (e: unknown) => e instanceof Error && e.name === 'AbortError');
  assert.deepEqual(a.waits, []);
  assert.equal(a.requests.length, 0);

  const inFetch = new AbortController();
  const b = build([() => { inFetch.abort(); throw new DOMException('cut', 'AbortError'); }], { signal: inFetch.signal });
  await assert.rejects(b.client.currentHistoryId(), (e: unknown) => e instanceof Error && e.name === 'AbortError');
  assert.deepEqual(b.waits, []);
  assert.equal(b.requests.length, 1);

  const same = new AbortController();
  const c = build([token(), json(503, {}), json(200, { historyId: '1005' })], { signal: same.signal });
  assert.equal(await c.client.currentHistoryId(), '1005');
  assert.equal(c.waits.length, 1);
  assert.equal(c.waits[0]?.signal, same.signal);
  const fetchSignal = c.requests[1]?.signal;
  assert.ok(fetchSignal !== undefined && !fetchSignal.aborted);
  same.abort();
  assert.equal(fetchSignal.aborted, true);

  const inWait = new AbortController();
  const g = script([token(), json(503, {}), json(200, { historyId: '1005' })]);
  const client = createGmailClient(CRED, {
    fetch: g.fetch,
    random: () => 0,
    signal: inWait.signal,
    wait: async (_ms, signal) => { inWait.abort(); throw signal?.reason; },
  });
  await assert.rejects(client.currentHistoryId(), (e: unknown) => e instanceof Error && e.name === 'AbortError');
  assert.equal(g.requests.length, 2);
});

test('CA-G19: 401 refreshes once; invalid_grant gives invalid_refresh; daily quota, permission and other 4xx are not retried; 404 depends on the method', async () => {
  const profile = () => json(200, { historyId: '1005' });

  const a = build([token(), json(401, {}), token(), profile()]);
  assert.equal(await a.client.currentHistoryId(), '1005');
  assert.equal(a.requests.filter((p) => p.url === URL_TOKEN).length, 2);
  assert.deepEqual(a.waits, []);

  const b = build([token(), json(401, {}), token(), json(401, {}), profile()]);
  await failure(b.client.currentHistoryId(), 'not_authorized', 'Gmail: not_authorized (HTTP 401)');
  assert.equal(b.requests.length, 4);

  const c = build([json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), profile()]);
  await failure(c.client.currentHistoryId(), 'invalid_refresh');
  assert.deepEqual(c.waits, []);
  assert.equal(c.requests.length, 1);

  const d = build([json(401, { error: 'invalid_client' }), profile()]);
  await failure(d.client.currentHistoryId(), 'not_authorized', 'Gmail: not_authorized (HTTP 401)');
  assert.equal(d.requests.length, 1);

  const noAccess = build([json(200, { token_type: 'Bearer' }), profile()]);
  await failure(noAccess.client.currentHistoryId(), 'not_authorized');

  const e = build([token(), reasonBody(403, 'dailyLimitExceeded'), profile()]);
  const daily = await failure(e.client.currentHistoryId(), 'daily_quota', 'Gmail: daily_quota (HTTP 403)');
  assert.equal(daily.transient, true);
  assert.deepEqual(e.waits, []);
  assert.equal(e.requests.length, 2);

  const f = build([token(), reasonBody(403, 'insufficientPermissions'), profile()]);
  const permission = await failure(f.client.currentHistoryId(), 'permission', 'Gmail: permission (HTTP 403)');
  assert.equal(permission.transient, false);
  assert.deepEqual(f.waits, []);

  for (const status of [400, 501]) {
    const g = build([token(), json(status, {}), profile()]);
    await failure(g.client.currentHistoryId(), 'http', `Gmail: http (HTTP ${status})`);
    assert.deepEqual(g.waits, [], `HTTP ${status}`);
    assert.equal(g.requests.length, 2);
  }

  const h = build([token(), json(404, {}), json(404, {}), json(404, {}), json(404, {})]);
  await assert.rejects(h.client.history('1'), ExpiredHistory);
  assert.equal(await h.client.rawMessage('x'), null);
  await failure(h.client.currentHistoryId(), 'http', 'Gmail: http (HTTP 404)');
  await failure(h.client.recent(500), 'http', 'Gmail: http (HTTP 404)');
  assert.deepEqual(h.waits, []);

  const noJson = build([token(), new Response('<html>hola</html>', { status: 200 })]);
  await failure(noJson.client.currentHistoryId(), 'http', 'Gmail: http (HTTP 200)');

  const noField = build([token(), json(200, { emailAddress: 'legales@empresa.test' }), json(200, { id: 'x', labelIds: ['INBOX'] })]);
  await failure(noField.client.currentHistoryId(), 'http', 'Gmail: http (HTTP 200)');
  await failure(noField.client.rawMessage('x'), 'http', 'Gmail: http (HTTP 200)');
});

test('CA-G20: GmailError messages are codes from a closed list with no body, token or credentials', async () => {
  const errors: GmailError[] = [];
  const sensitiveBody = { error: { message: `${SUBJECT} ${ID} ${SECRET} ${REFRESH} ${ACCESS}`, errors: [{ reason: 'oddReason', message: SUBJECT }] } };

  const network = build([token(), ...Array.from({ length: 5 }, () => new TypeError(`${SUBJECT} ${ACCESS}`))]);
  errors.push(await failure(network.client.currentHistoryId(), 'network', 'Gmail: network'));

  const server = build([token(), ...Array.from({ length: 5 }, () => json(500, sensitiveBody))]);
  errors.push(await failure(server.client.currentHistoryId(), 'quota_or_server', 'Gmail: quota_or_server (HTTP 500)'));

  const refresh = build([json(400, { error: 'invalid_grant', error_description: `${SUBJECT} ${REFRESH}` })]);
  errors.push(await failure(refresh.client.currentHistoryId(), 'invalid_refresh',
    'Gmail: invalid_refresh (HTTP 400): run npm run authorize-gmail again'));

  const odd = build([token(), json(409, sensitiveBody)]);
  errors.push(await failure(odd.client.currentHistoryId(), 'http', 'Gmail: http (HTTP 409)'));

  const others = build([token(), reasonBody(403, 'oddReason'), json(401, sensitiveBody), token(), json(401, sensitiveBody)]);
  errors.push(await failure(others.client.currentHistoryId(), 'permission'));
  errors.push(await failure(others.client.currentHistoryId(), 'not_authorized'));

  const forbidden = [SUBJECT, 'Acme', ID, SECRET, REFRESH, ACCESS, 'oddReason', 'googleapis', 'Bearer'];
  for (const e of errors) {
    for (const p of forbidden) {
      assert.ok(!e.message.includes(p), `message "${e.message}" contains "${p}"`);
      assert.ok(!(e.stack ?? '').includes(p), `stack of "${e.message}" contains "${p}"`);
    }
    assert.equal(e.cause, undefined);
    assert.equal(e.name, 'GmailError');
  }

  const codes: GmailErrorCode[] = ['network', 'quota_or_server', 'daily_quota', 'not_authorized', 'invalid_refresh', 'permission', 'http'];
  assert.deepEqual(codes.filter((c) => new GmailError(c, null).transient), ['network', 'quota_or_server', 'daily_quota']);
  assert.equal(new GmailError('permission', 403).message, 'Gmail: permission (HTTP 403)');
});
