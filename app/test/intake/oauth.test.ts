import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect } from 'node:net';
import { authorize, FailedAuthorization, SCOPE } from '../../src/intake/sources/oauth.ts';
import type { AuthorizationCode } from '../../src/intake/sources/oauth.ts';
import { fetchGoogle, browser } from './fake-mailbox.ts';
import type { Page, GoogleResponse as Response } from './fake-mailbox.ts';

const PAGE = 'Authorization finished. You can close this window and go back to the terminal.';
const CLIENT = { clientId: 'test-client-id', clientSecret: 'not-real-test-secret', account: 'legales@empresa.test' };

test('CA-G1: the URL carries PKCE S256, state, login_hint, scope gmail.readonly and a redirect to 127.0.0.1, and requests without parameters are ignored', async () => {
  const google = fetchGoogle();
  let url = '';
  let favicon = 0;
  let page: Promise<Page> = Promise.resolve({ status: 0, text: '' });
  const refresh = await authorize({
    ...CLIENT, fetch: google, wait: 2000,
    showUrl: (u) => {
      url = u;
      page = (async () => {
        const r = await fetch(`${new URL(u).searchParams.get('redirect_uri')}/favicon.ico`);
        await r.text();
        favicon = r.status;
        return browser(u);
      })();
    },
  });
  assert.equal(refresh, 'not-real-test-refresh');
  assert.equal(favicon, 404, 'a request without parameters gets 404 and does not end the wait');
  assert.equal((await page).status, 200);

  const u = new URL(url);
  assert.equal(u.protocol, 'https:');
  assert.equal(u.host, 'accounts.google.com');
  assert.equal(u.pathname, '/o/oauth2/v2/auth');
  const q = u.searchParams;
  assert.equal(q.get('client_id'), 'test-client-id');
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('scope'), SCOPE);
  assert.equal(SCOPE, 'https://www.googleapis.com/auth/gmail.readonly');
  assert.equal(q.get('login_hint'), 'legales@empresa.test');
  assert.match(q.get('redirect_uri') ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.ok((q.get('state') ?? '').length >= 16);

  const exchange = google.requests.find((p) => p.method === 'POST');
  const verifier = exchange?.body?.get('code_verifier') ?? '';
  assert.equal(verifier.length, 64);
  assert.equal(q.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
});

// Tries to open a local TCP connection and closes it right away. 127.0.0.2 is loopback on Linux: it does not reach the network.
function connects(host: string, port: number): Promise<boolean> {
  return new Promise((ok) => {
    const s = connect({ host, port });
    s.once('connect', () => { s.destroy(); ok(true); });
    s.once('error', () => ok(false));
  });
}

test('CA-G1: the loopback server listens only on 127.0.0.1', { skip: process.platform !== 'linux' && '127.0.0.2 is only guaranteed to be loopback on Linux' }, async () => {
  let other: Promise<boolean> = Promise.resolve(true);
  let page: Promise<Page> = Promise.resolve({ status: 0, text: '' });
  await authorize({
    ...CLIENT, fetch: fetchGoogle(), wait: 2000,
    showUrl: (u) => {
      const port = Number(new URL(new URL(u).searchParams.get('redirect_uri') ?? '').port);
      other = connects('127.0.0.2', port);
      page = other.then(() => browser(u));
    },
  });
  assert.equal((await page).status, 200, 'it does answer on 127.0.0.1');
  assert.equal(await other, false, 'it accepts no connections on another local address');
});

test('CA-G2: with consent, the right scope and the right account it returns the refresh token and the page repeats no parameters', async () => {
  const google = fetchGoogle();
  let url = '';
  let page: Promise<Page> = Promise.resolve({ status: 0, text: '' });
  const refresh = await authorize({ ...CLIENT, fetch: google, wait: 2000, showUrl: (u) => { url = u; page = browser(u); } });
  assert.equal(refresh, 'not-real-test-refresh');

  const q = new URL(url).searchParams;
  assert.deepEqual(google.requests.map((p) => `${p.method} ${p.url}`), [
    'POST https://oauth2.googleapis.com/token',
    'GET https://gmail.googleapis.com/gmail/v1/users/me/profile',
  ]);
  const [exchange, profile] = google.requests;
  assert.equal(exchange?.body?.get('code'), 'test-code');
  assert.equal(exchange?.body?.get('grant_type'), 'authorization_code');
  assert.equal(exchange?.body?.get('redirect_uri'), q.get('redirect_uri'));
  assert.equal(exchange?.body?.get('client_id'), 'test-client-id');
  assert.equal(exchange?.body?.get('client_secret'), 'not-real-test-secret');
  assert.equal(profile?.authorization, 'Bearer not-real-test-access');

  const { status, text } = await page;
  assert.equal(status, 200);
  assert.equal(text, PAGE);
  assert.ok(!text.includes('test-code'));
  assert.ok(!text.includes(q.get('state') ?? '-'));
});

test('CA-G3: different state, rejection, exchange error, no refresh token, extra scope, different account or timeout throw FailedAuthorization', async () => {
  const cases: { code: AuthorizationCode; back?: (p: URLSearchParams) => void; exchange?: Response; profile?: Response; noGoogle?: boolean }[] = [
    { code: 'different_state', back: (p) => p.set('state', 'other-state'), noGoogle: true },
    { code: 'rejected_consent', back: (p) => { p.delete('code'); p.set('error', 'access_denied'); }, noGoogle: true },
    { code: 'google_error', back: (p) => { p.delete('code'); p.set('error', 'server_error'); }, noGoogle: true },
    { code: 'no_code', back: (p) => p.delete('code'), noGoogle: true },
    { code: 'rejected_exchange', exchange: { status: 400, body: { error: 'invalid_grant' } } },
    { code: 'network', exchange: 'network' },
    { code: 'no_refresh_token', exchange: { body: { access_token: 'not-real-test-access', scope: SCOPE, token_type: 'Bearer' } } },
    {
      code: 'different_scope',
      exchange: { body: { access_token: 'not-real-test-access', refresh_token: 'not-real-test-refresh', scope: `${SCOPE} https://www.googleapis.com/auth/gmail.send`, token_type: 'Bearer' } },
    },
    { code: 'failed_profile', profile: { status: 500, body: { error: { code: 500 } } } },
    { code: 'different_account', profile: { body: { emailAddress: 'sofia.paz@empresa.test', historyId: '1' } } },
  ];
  for (const c of cases) {
    const google = fetchGoogle({ ...(c.exchange === undefined ? {} : { exchange: c.exchange }), ...(c.profile === undefined ? {} : { profile: c.profile }) });
    let page: Promise<Page> = Promise.resolve({ status: 0, text: '' });
    await assert.rejects(
      authorize({ ...CLIENT, fetch: google, wait: 2000, showUrl: (u) => { page = browser(u, c.back); } }),
      (e: unknown) => {
        assert.ok(e instanceof FailedAuthorization, c.code);
        assert.equal(e.code, c.code);
        assert.equal(e.message, `Authorization failed: ${c.code}`);
        assert.ok(!String(e.stack).includes('sofia.paz'), 'the message does not show the authorized account');
        return true;
      },
      c.code,
    );
    assert.equal((await page).text, PAGE, c.code);
    if (c.noGoogle === true) assert.equal(google.requests.length, 0, `${c.code}: the token endpoint is not called`);
  }

  const google = fetchGoogle();
  const start = Date.now();
  await assert.rejects(
    authorize({ ...CLIENT, fetch: google, wait: 100, showUrl: () => {} }),
    (e: unknown) => e instanceof FailedAuthorization && e.code === 'timed_out' && e.message === 'Authorization failed: timed_out',
  );
  assert.ok(Date.now() - start < 1500);
  assert.equal(google.requests.length, 0);
});
