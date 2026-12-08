import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const WAIT_MS = 300_000;
export type AuthorizationCode =
  | 'timed_out' | 'different_state' | 'rejected_consent' | 'google_error' | 'no_code'
  | 'network' | 'rejected_exchange' | 'no_refresh_token' | 'different_scope' | 'failed_profile' | 'different_account';

// The message is only the code: never the OAuth code, the state, tokens or the authorized account.
export class FailedAuthorization extends Error {
  override name = 'FailedAuthorization';
  code: AuthorizationCode;
  constructor(code: AuthorizationCode) {
    super(`Authorization failed: ${code}`);
    this.code = code;
  }
}

const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const PROFILE = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const PAGE = 'Authorization finished. You can close this window and go back to the terminal.';

async function jsonBody(r: Response): Promise<Record<string, unknown>> {
  try {
    const j: unknown = await r.json();
    return typeof j === 'object' && j !== null ? j as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

// Desktop-app OAuth flow with PKCE S256 on loopback (05 §4.4). Returns the refresh token;
// it writes no files and prints nothing: the URL goes out only through `showUrl`.
export async function authorize(o: {
  clientId: string; clientSecret: string; account: string;
  showUrl: (url: string) => void;
  fetch?: typeof fetch;
  wait?: number;
}): Promise<string> {
  const request = o.fetch ?? globalThis.fetch;
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  const server = createServer();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((ok, bad) => {
      server.once('error', bad);
      server.listen(0, '127.0.0.1', () => ok());
    });
    const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const round = new Promise<URLSearchParams>((ok, bad) => {
      timer = setTimeout(() => bad(new FailedAuthorization('timed_out')), o.wait ?? WAIT_MS);
      let handled = false;
      server.on('request', (req, res) => {
        const q = new URL(req.url ?? '/', redirect).searchParams;
        if (handled || !(q.has('state') || q.has('code') || q.has('error'))) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
          return;
        }
        handled = true;
        // Fixed text: it repeats no URL parameter. It continues once the response has gone out.
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end(PAGE, () => ok(q));
      });
    });
    o.showUrl(`${AUTHORIZE}?${new URLSearchParams({
      client_id: o.clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPE,
      code_challenge: challenge, code_challenge_method: 'S256', state, login_hint: o.account,
    })}`);
    const q = await round;
    if (q.get('state') !== state) throw new FailedAuthorization('different_state');
    const error = q.get('error');
    if (error !== null) throw new FailedAuthorization(error === 'access_denied' ? 'rejected_consent' : 'google_error');
    const code = q.get('code');
    if (code === null) throw new FailedAuthorization('no_code');

    let exchange: Response;
    try {
      exchange = await request(TOKEN, {
        method: 'POST',
        body: new URLSearchParams({
          client_id: o.clientId, client_secret: o.clientSecret, code, code_verifier: verifier,
          grant_type: 'authorization_code', redirect_uri: redirect,
        }),
      });
    } catch {
      throw new FailedAuthorization('network');
    }
    if (!exchange.ok) throw new FailedAuthorization('rejected_exchange');
    const token = await jsonBody(exchange);
    const refresh = token.refresh_token;
    if (typeof refresh !== 'string' || refresh === '') throw new FailedAuthorization('no_refresh_token');
    const scopes = typeof token.scope === 'string' ? token.scope.split(' ').filter(Boolean) : [];
    if (scopes.length !== 1 || scopes[0] !== SCOPE) throw new FailedAuthorization('different_scope');
    const access = token.access_token;
    if (typeof access !== 'string' || access === '') throw new FailedAuthorization('failed_profile');

    let profile: Response;
    try {
      profile = await request(PROFILE, { method: 'GET', headers: { authorization: `Bearer ${access}` } });
    } catch {
      throw new FailedAuthorization('network');
    }
    if (!profile.ok) throw new FailedAuthorization('failed_profile');
    const email = (await jsonBody(profile)).emailAddress;
    if (typeof email !== 'string' || email === '') throw new FailedAuthorization('failed_profile');
    if (email.toLowerCase() !== o.account.toLowerCase()) throw new FailedAuthorization('different_account');
    return refresh;
  } finally {
    clearTimeout(timer);
    server.closeAllConnections();
    server.close();
  }
}
