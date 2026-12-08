import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eml } from './helpers.ts';
import { DEMO } from './test-paths.ts';
import type { GmailClient, RawMessage, HistoryPage } from '../../src/intake/sources/gmail.ts';
import { ExpiredHistory } from '../../src/intake/sources/gmail.ts';
import { SCOPE } from '../../src/intake/sources/oauth.ts';

interface Saved { id: string; labelIds: string[]; raw: string; deleted: boolean }

// In-memory mailbox with the Gmail semantics that sync uses (05 §9.1).
export class FakeMailbox implements GmailClient {
  byPage = 100;
  minValid = 0;                              // history(since) with Number(since) < minValid throws ExpiredHistory
  failIn: string | null = null;                // rawMessage(failIn) throws this.error()
  error: () => Error = () => new Error('test failure');
  ownAccount = 'legales@empresa.test';
  expiration = Date.UTC(2026, 11, 13, 10, 0, 0);   // 1797156000000 -> 2026-12-13T10:00:00.000Z
  watches: string[] = [];                        // topic of each watch()
  accounts = 0;                                   // number of calls to account()
  watchFailure: (() => Error) | null = null;       // if set, watch() throws this
  calls: string[] = [];                       // 'profile' | `history ${since} ${page ?? '-'}` | `list ${bound}` | `get ${id}`
  #historyId = 1000;
  #records: { hid: number; id: string }[] = [];
  #messages = new Map<string, Saved>();       // in arrival order

  add(id: string, content: Uint8Array | string, labelIds: string[] = ['INBOX'], o: { padding?: boolean } = {}): void {
    if (this.#messages.has(id)) throw new Error(`id repeated in the mailbox: ${id}`);
    const bytes = Buffer.from(content);
    const raw = o.padding === true
      ? bytes.toString('base64').replaceAll('+', '-').replaceAll('/', '_')
      : bytes.toString('base64url');
    this.#messages.set(id, { id, labelIds: [...labelIds], raw, deleted: false });
    this.#record(id);
  }

  label(id: string, labelIds: string[]): void {
    const m = this.#messages.get(id);
    if (m === undefined) throw new Error(`id not in the mailbox: ${id}`);
    m.labelIds = [...labelIds];
    this.#record(id);
  }

  remove(id: string): void {
    const m = this.#messages.get(id);
    if (m === undefined) throw new Error(`id not in the mailbox: ${id}`);
    m.deleted = true;
  }

  #record(id: string): void {
    this.#historyId += 1;
    this.#records.push({ hid: this.#historyId, id });
  }

  // account() and watch() do not write to `calls`: the sync tests compare that list.
  async account(): Promise<string> {
    this.accounts += 1;
    return this.ownAccount;
  }

  async watch(topic: string): Promise<{ expiration: number }> {
    this.watches.push(topic);
    if (this.watchFailure !== null) throw this.watchFailure();
    return { expiration: this.expiration };
  }

  async currentHistoryId(): Promise<string> {
    this.calls.push('profile');
    return String(this.#historyId);
  }

  async history(since: string, page?: string): Promise<HistoryPage> {
    this.calls.push(`history ${since} ${page ?? '-'}`);
    if (Number(since) < this.minValid) throw new ExpiredHistory();
    const fresh = this.#records.filter((r) => r.hid > Number(since));
    const i = Number(page ?? 0);
    const end = i + this.byPage;
    return {
      ids: fresh.slice(i, end).map((r) => r.id),
      historyId: String(this.#historyId),
      ...(end < fresh.length ? { next: String(end) } : {}),
    };
  }

  async recent(bound: number): Promise<{ ids: string[]; hasMore: boolean }> {
    this.calls.push(`list ${bound}`);
    const all = [...this.#messages.values()].filter((m) => !m.deleted && m.labelIds.includes('INBOX')).reverse();
    return { ids: all.slice(0, bound).map((m) => m.id), hasMore: all.length > bound };
  }

  async rawMessage(id: string): Promise<RawMessage | null> {
    this.calls.push(`get ${id}`);
    if (id === this.failIn) throw this.error();
    const m = this.#messages.get(id);
    return m === undefined || m.deleted ? null : { id: m.id, labelIds: [...m.labelIds], raw: m.raw };
  }
}

// Environment for the spawnSync calls: this process's, without GMAIL_* or INTAKE_BASE, plus whatever the case sets (05 §9.1).
export function envWithoutGmail(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('GMAIL_') && key !== 'INTAKE_BASE') env[key] = value;
  }
  return { ...env, ...extra };
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Maps the fake mailbox to the real Gmail API and the token endpoint, to test the HTTP client
// end to end without network (05 §9.1). While `failures` remain, each GET to Gmail returns the first one.
export function mailboxFetch(b: FakeMailbox, o: { snippet?: string; failures?: Response[] } = {}): typeof fetch {
  const failures = o.failures ?? [];
  const fake = async (entry: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(entry instanceof Request ? entry.url : String(entry));
    const method = init?.method ?? (entry instanceof Request ? entry.method : 'GET');
    if (method === 'POST' && url.href === URL_TOKEN) {
      return json({ access_token: 'not-real-test-access', expires_in: 3599, token_type: 'Bearer' });
    }
    const path = url.href.startsWith(`${API}/`) ? url.pathname.slice(new URL(API).pathname.length) : null;
    if (method !== 'GET' || path === null) throw new Error('unexpected URL');
    const failure = failures.shift();
    if (failure !== undefined) return failure;
    const p = url.searchParams;
    if (path === '/profile') return json({ emailAddress: 'legales@empresa.test', historyId: await b.currentHistoryId() });
    if (path === '/history') {
      let page: HistoryPage;
      try {
        page = await b.history(p.get('startHistoryId') ?? '', p.get('pageToken') ?? undefined);
      } catch (e) {
        if (e instanceof ExpiredHistory) return json({ error: { code: 404, message: 'Not Found' } }, 404);
        throw e;
      }
      return json({
        history: [{ id: page.historyId, messagesAdded: page.ids.map((id) => ({ message: { id, threadId: id } })) }],
        historyId: page.historyId,
        nextPageToken: page.next,
      });
    }
    if (path === '/messages') {
      const r = await b.recent(Number(p.get('maxResults')));
      return json({ messages: r.ids.map((id) => ({ id, threadId: id })), nextPageToken: r.hasMore ? 'more' : undefined });
    }
    if (path.startsWith('/messages/') && p.get('format') === 'raw') {
      const m = await b.rawMessage(decodeURIComponent(path.slice('/messages/'.length)));
      if (m === null) return json({ error: { code: 404, message: 'Not Found' } }, 404);
      return json({ id: m.id, threadId: m.id, labelIds: m.labelIds, snippet: o.snippet ?? '', raw: m.raw });
    }
    throw new Error('unexpected URL');
  };
  return fake as typeof fetch;
}

const DEMO_EMAILS = join(DEMO, 'email');

// The 12 .eml files of the demo inbox in alphabetical order, with the name without extension as the Gmail id.
export const demo = () => readdirSync(DEMO_EMAILS).filter((a) => a.endsWith('.eml')).sort()
  .map((a) => ({ id: a.replace('.eml', ''), content: readFileSync(join(DEMO_EMAILS, a)) }));

// A valid test NDA request; `broken` has no From and gives no_sender.
export const email = (id: string, hour = '10:00', from = 'laura.gomez@empresa.test') => eml(
  [`From: ${from}`, 'To: legales@empresa.test', `Date: Mon, 16 Nov 2026 ${hour}:00 +0000`, `Message-ID: <${id}@empresa.test>`, 'Subject: NDA con Acme Logistica S.A.'],
  'Necesito un NDA con Acme Logistica S.A. para evaluar la integracion del sistema de envios.');
export const broken = eml(['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <roto@empresa.test>', 'Subject: Clausula reservada de prueba'],
  'Texto reservado del mail ilegible de prueba');

export interface Page { status: number; text: string }

// "Browser" for the OAuth tests: goes back to the loopback with the URL's state and code=test-code, unless
// the case changes it. It is the only real fetch in these tests and only goes to 127.0.0.1. It never rejects: a failure gives status 0.
export async function browser(url: string, change: (p: URLSearchParams) => void = () => {}): Promise<Page> {
  const u = new URL(url);
  const p = new URLSearchParams({ state: u.searchParams.get('state') ?? '', code: 'test-code' });
  change(p);
  try {
    const r = await fetch(`${u.searchParams.get('redirect_uri')}/?${p}`);
    return { status: r.status, text: await r.text() };
  } catch {
    return { status: 0, text: '' };
  }
}

export interface GoogleRequest { url: string; method: string; body: URLSearchParams | null; authorization: string | null }
export type GoogleResponse = { status?: number; body?: unknown } | 'network';

// Fake Google for the token exchange and the profile. Records each request in `requests`.
export function fetchGoogle(o: { exchange?: GoogleResponse; profile?: GoogleResponse } = {}): typeof fetch & { requests: GoogleRequest[] } {
  const requests: GoogleRequest[] = [];
  const reply = (r: GoogleResponse, body: unknown): Response => {
    if (r === 'network') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(r.body ?? body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  const fake = async (entry: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(entry instanceof Request ? entry.url : entry);
    const method = init?.method ?? 'GET';
    const authorization = new Headers(init?.headers).get('authorization');
    requests.push({ url, method, body: init?.body === undefined ? null : new URLSearchParams(String(init.body)), authorization });
    if (method === 'POST' && url === 'https://oauth2.googleapis.com/token') {
      return reply(o.exchange ?? {}, {
        access_token: 'not-real-test-access', refresh_token: 'not-real-test-refresh', scope: SCOPE, token_type: 'Bearer',
      });
    }
    if (method === 'GET' && url === 'https://gmail.googleapis.com/gmail/v1/users/me/profile') {
      return reply(o.profile ?? {}, { emailAddress: 'Legales@Empresa.test', historyId: '1' });
    }
    throw new Error('unexpected URL');
  };
  return Object.assign(fake as typeof fetch, { requests });
}
