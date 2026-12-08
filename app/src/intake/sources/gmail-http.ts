import { setTimeout as sleep } from 'node:timers/promises';
import type { Credentials } from './credentials.ts';
import { ExpiredHistory } from './gmail.ts';
import type { GmailClient, RawMessage, HistoryPage } from './gmail.ts';

export const ATTEMPTS = 5;
export const MAX_TIME_MS = 30_000;
export type GmailErrorCode =
  | 'network' | 'quota_or_server' | 'daily_quota'          // transient
  | 'not_authorized' | 'invalid_refresh' | 'permission' | 'http';

// The message is only code and status: it never carries body, URL, tokens or credentials (05 §6).
export class GmailError extends Error {
  override name = 'GmailError';
  code: GmailErrorCode;
  status: number | null;
  transient: boolean;

  constructor(code: GmailErrorCode, status: number | null) {
    super(`Gmail: ${code}` + (status === null ? '' : ` (HTTP ${status})`)
      + (code === 'invalid_refresh' ? ': run npm run authorize-gmail again' : ''));
    this.code = code;
    this.status = status;
    this.transient = code === 'network' || code === 'quota_or_server' || code === 'daily_quota';
  }
}

export interface HttpDependencies {
  fetch?: typeof fetch;                                        // defaults to globalThis.fetch
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>; // defaults to setTimeout from node:timers/promises with { signal }
  random?: () => number;                                         // defaults to Math.random
  signal?: AbortSignal;
  attempts?: number;                                           // defaults to ATTEMPTS
  maxTime?: number;                                       // ms per request; defaults to MAX_TIME_MS
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const RATE_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

interface Response { status: number; body: unknown }   // body: parsed JSON, or undefined if it was not JSON

const object = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : {};
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const texts = (x: unknown): string[] => list(x).filter((v): v is string => typeof v === 'string');
const ok = (status: number) => status >= 200 && status < 300;

// The reasons of a Gmail error (`error.errors[].reason`). Used only to decide; never copied.
const reasons = (body: unknown): string[] =>
  list(object(object(body)['error'])['errors']).map((e) => object(e)['reason']).filter((r): r is string => typeof r === 'string');

export function createGmailClient(cred: Credentials, deps: HttpDependencies = {}): GmailClient {
  const doFetch = deps.fetch ?? globalThis.fetch;
  const wait = deps.wait ?? ((ms: number, signal?: AbortSignal) => sleep(ms, undefined, { signal: signal }));
  const random = deps.random ?? Math.random;
  const signal = deps.signal;
  const attempts = deps.attempts ?? ATTEMPTS;
  const maxTime = deps.maxTime ?? MAX_TIME_MS;
  let access: string | null = null;   // access token: only in this closure

  function throwIfAborted(): void {
    if (signal?.aborted === true) throw signal.reason;
  }

  // One HTTP request. null = the network failed or the time ran out; an abort from the signal is rethrown.
  async function send(url: string, init: RequestInit): Promise<Response | null> {
    throwIfAborted();
    const time = AbortSignal.timeout(maxTime);
    let status: number;
    let text: string;
    try {
      const r = await doFetch(url, { ...init, signal: signal === undefined ? time : AbortSignal.any([signal, time]) });
      status = r.status;
      text = await r.text();
    } catch {
      throwIfAborted();
      return null;
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status, body };
  }

  // Retries network failures and transient statuses with exponential backoff and jitter. The counter is shared
  // across the rounds of one request (a 401 does not use up an attempt).
  async function withRetries(
    run: () => Promise<Response | null>, byRate: boolean, used = { n: 0 },
  ): Promise<Response> {
    for (;;) {
      const r = await run();
      const retry = r === null || RETRYABLE_STATUSES.has(r.status)
        || (byRate && r.status === 403 && reasons(r.body).some((x) => RATE_REASONS.has(x)));
      if (!retry) return r;
      used.n += 1;
      if (used.n >= attempts) throw r === null ? new GmailError('network', null) : new GmailError('quota_or_server', r.status);
      await wait(2 ** (used.n - 1) * 1000 + Math.floor(random() * 1000), signal);
      throwIfAborted();
    }
  }

  async function exchange(): Promise<string> {
    const body = new URLSearchParams({
      client_id: cred.clientId, client_secret: cred.clientSecret, refresh_token: cred.refreshToken, grant_type: 'refresh_token',
    });
    const r = await withRetries(() => send(URL_TOKEN, { method: 'POST', body: body }), false);
    const data = object(r.body);
    if (ok(r.status)) {
      const token = data['access_token'];
      if (typeof token === 'string' && token !== '') return token;
      throw new GmailError('not_authorized', r.status);
    }
    if ((r.status === 400 || r.status === 401) && data['error'] === 'invalid_grant') throw new GmailError('invalid_refresh', r.status);
    throw new GmailError('not_authorized', r.status);
  }

  // GET to Gmail. Returns 2xx and 404 responses (each method decides what the 404 means).
  async function get(path: string, params: URLSearchParams): Promise<Response> {
    const query = params.toString();
    const url = `${API}${path}${query === '' ? '' : `?${query}`}`;
    const used = { n: 0 };
    let refreshed = false;
    for (;;) {
      access ??= await exchange();
      const token = access;
      const r = await withRetries(() => send(url, { headers: { authorization: `Bearer ${token}` } }), true, used);
      if (ok(r.status) || r.status === 404) return r;
      if (r.status === 401) {
        if (refreshed) throw new GmailError('not_authorized', 401);
        refreshed = true;
        access = null;
        continue;
      }
      if (r.status === 403) throw new GmailError(reasons(r.body).includes('dailyLimitExceeded') ? 'daily_quota' : 'permission', 403);
      throw new GmailError('http', r.status);
    }
  }

  // A 2xx that is not JSON or lacks the field we use is a protocol error.
  function textField(r: Response, field: string): string {
    const v = object(r.body)[field];
    if (r.body === undefined || typeof v !== 'string') throw new GmailError('http', r.status);
    return v;
  }

  return {
    async currentHistoryId(): Promise<string> {
      const r = await get('/profile', new URLSearchParams());
      if (r.status === 404) throw new GmailError('http', 404);
      return textField(r, 'historyId');
    },

    async history(since: string, page?: string): Promise<HistoryPage> {
      const params = new URLSearchParams({ startHistoryId: since, labelId: 'INBOX' });
      params.append('historyTypes', 'messageAdded');
      params.append('historyTypes', 'labelAdded');
      params.append('maxResults', '500');
      if (page !== undefined) params.append('pageToken', page);
      const r = await get('/history', params);
      if (r.status === 404) throw new ExpiredHistory();
      const historyId = textField(r, 'historyId');
      const data = object(r.body);
      const idOf = (x: unknown) => object(object(x)['message'])['id'];
      const ids = list(data['history']).flatMap((h) => {
        const log = object(h);
        const added = list(log['messagesAdded']).map(idOf);
        const withInbox = list(log['labelsAdded']).filter((x) => texts(object(x)['labelIds']).includes('INBOX')).map(idOf);
        return [...added, ...withInbox].filter((id): id is string => typeof id === 'string');
      });
      const next = data['nextPageToken'];
      return { ids, historyId, ...(typeof next === 'string' ? { next } : {}) };
    },

    async recent(bound: number): Promise<{ ids: string[]; hasMore: boolean }> {
      const r = await get('/messages', new URLSearchParams({ labelIds: 'INBOX', maxResults: String(bound) }));
      if (r.status === 404) throw new GmailError('http', 404);
      if (r.body === undefined) throw new GmailError('http', r.status);
      const data = object(r.body);
      const ids = list(data['messages']).map((m) => object(m)['id']).filter((id): id is string => typeof id === 'string');
      return { ids, hasMore: data['nextPageToken'] !== undefined };
    },

    async rawMessage(id: string): Promise<RawMessage | null> {
      const r = await get(`/messages/${encodeURIComponent(id)}`, new URLSearchParams({ format: 'raw' }));
      if (r.status === 404) return null;
      // Only id, labelIds and raw: the snippet and the rest of the response are discarded here.
      return { id: textField(r, 'id'), labelIds: texts(object(r.body)['labelIds']), raw: textField(r, 'raw') };
    },
  };
}
