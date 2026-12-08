import { cursorNumber } from './events.ts';
import type { Cursor, EventSource, PermissionsEvent, EventRead } from './events.ts';
import { ACCESSES, VISIBLE_FIELDS, ACCESS_RESULTS, ROLES_ON_REQUEST } from './permissions.ts';
import type { Access, VisibleField, VisibleDecision, RequestSummary, AccessResult } from './permissions.ts';
import { ROLES } from './people.ts';
import type { User, UserId } from './people.ts';
import { REQUEST_STATUSES, FIELD_NAMES, TRACKS } from './vocabulary.ts';
import type { Missing } from './vocabulary.ts';

export const SIGNATURE_HEADER = 'x-service-signature';       // lowercase, as node:http gives it
export const SIGNATURE_WINDOW_S = 60;                       // seconds accepted backward and forward
export const SECRET_ENV = 'SERVICES_SECRET';     // same variable name in both services
export const EVENTS_PATH = '/internal/permissions/events';
export const eventsPath = (since: Cursor | null): string => (since === null ? EVENTS_PATH : `${EVENTS_PATH}?since=${encodeURIComponent(since)}`);
export const VISIBLE_PATH = '/internal/permissions/visible';
export const ACCESS_PATH = '/internal/permissions/access';
export const FIELDS_PATH = '/internal/permissions/fields';
export const PEOPLE_PATH = '/internal/permissions/people';   // signed GET: the registry of people and roles, for app
export const QUERY_CAP = 1024 * 1024;                          // bytes of a query body; more gets the 404

// The contract between app and the permissions API: paths, signature and the shape of each query and response.
// Both services import it; neither imports code from the other.

function object(x: unknown): Record<string, unknown> | undefined {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined;
}
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const integer = (v: unknown, min: number): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? v : undefined);
// Same ID format the Intake and app's public routes require.
const REQUEST_ID = /^P-\d{4,}$/;
const parseRequestId = (v: unknown): string | undefined => { const t = text(v); return t !== undefined && REQUEST_ID.test(t) ? t : undefined; };

function list(v: unknown): readonly unknown[] | undefined {
  return Array.isArray(v) ? (v as readonly unknown[]) : undefined;
}

function texts(v: unknown): readonly string[] | undefined {
  const xs = list(v);
  if (xs === undefined) return undefined;
  const r: string[] = [];
  for (const x of xs) {
    const t = text(x);
    if (t === undefined) return undefined;
    r.push(t);
  }
  return r;
}

function parseMissing(v: unknown): readonly Missing[] | undefined {
  const xs = list(v);
  if (xs === undefined) return undefined;
  const r: Missing[] = [];
  for (const x of xs) {
    const n = FIELD_NAMES.find((c) => c === x);
    if (n === undefined) return undefined;
    r.push(n);
  }
  return r;
}

function summary(x: unknown, requestId: string): RequestSummary | undefined {
  const f = object(x);
  if (f === undefined || f.id !== requestId) return undefined;
  const status = REQUEST_STATUSES.find((e) => e === f.status);
  const assignee = f.assignee === null ? null : text(f.assignee);
  const missing = parseMissing(f.missing);
  const requesters = texts(f.requesters);
  if (status === undefined || assignee === undefined || missing === undefined || requesters === undefined) return undefined;
  return { id: requestId, status, assignee, missing, requesters };
}

function map<T>(x: unknown, f: (e: unknown) => T | undefined): readonly T[] | undefined {
  const xs = list(x);
  if (xs === undefined) return undefined;
  const r: T[] = [];
  for (const e of xs) {
    const v = f(e);
    if (v === undefined) return undefined;
    r.push(v);
  }
  return r;
}

const ACCESS_ACTIONS = ['access_allowed', 'access_denied'] as const;

function permissionsEvent(x: unknown): PermissionsEvent | undefined {
  const h = object(x);
  if (h === undefined || Object.keys(h).length !== 6) return undefined;
  const id = text(h.id);
  const at = text(h.at);
  const user = h.user === null ? null : text(h.user);
  if (id === undefined || cursorNumber('permissions', id) === undefined || h.source !== 'permissions') return undefined;
  if (at === undefined || Number.isNaN(Date.parse(at)) || user === undefined) return undefined;
  if (h.action === 'listing') {
    const count = integer(h.count, 0);
    return count === undefined ? undefined : { id, source: 'permissions', at, user, action: 'listing', count };
  }
  const requestId = parseRequestId(h.requestId);
  const action = ACCESS_ACTIONS.find((a) => a === h.action);
  if (requestId === undefined || action === undefined) return undefined;
  return { id, source: 'permissions', at, requestId, user, action };
}

export function permissionsEventRead(x: unknown): EventRead<PermissionsEvent> | undefined {
  const o = object(x);
  if (o === undefined) return undefined;
  if (o.kind === 'invalid_cursor') return { kind: 'invalid_cursor' };
  if (o.kind !== 'ok') return undefined;
  const cursor = o.cursor === null ? null : text(o.cursor);
  const events = map(o.events, permissionsEvent);
  if (cursor === undefined || events === undefined) return undefined;
  return { kind: 'ok', events, cursor };
}

export type SignatureVerification = 'valid' | 'invalid';

const SIGNATURE_FORMAT = /^t=([1-9]\d{0,11}),f=([0-9a-f]{64})$/;
const signedText = (method: string, path: string, t: number, bodyHash?: string): string =>
  bodyHash === undefined ? `v1\n${method}\n${path}\n${t}` : `v2\n${method}\n${path}\n${t}\n${bodyHash}`;
// new Uint8Array(body) copies into a Uint8Array<ArrayBuffer>, which is what subtle.digest wants in the TS 7 types.
const hashOf = async (body: Uint8Array): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new Uint8Array(body)));
const secondsNow = (): number => Math.floor(Date.now() / 1000);
const hmacKey = (secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
function hexBytes(h: string): Uint8Array<ArrayBuffer> {
  const r = new Uint8Array(new ArrayBuffer(h.length / 2));
  for (let i = 0; i < r.length; i++) r[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return r;
}

// With an empty secret, importKey rejects and so does the promise.
export async function signRequest(secret: string, method: string, path: string, t: number = secondsNow()): Promise<string> {
  const f = hex(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), new TextEncoder().encode(signedText(method, path, t))));
  return `t=${t},f=${f}`;
}

// Never rejects. The signature is checked with subtle.verify (constant time), without computing the expected one as text.
export async function verifySignature(value: unknown, secret: string, method: string, path: string, now: number = secondsNow()): Promise<SignatureVerification> {
  if (typeof value !== 'string') return 'invalid';
  const m = SIGNATURE_FORMAT.exec(value);
  if (m === null) return 'invalid';
  const t = Number(m[1]);
  if (Math.abs(now - t) > SIGNATURE_WINDOW_S) return 'invalid';
  try {
    return (await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), hexBytes(m[2] ?? ''), new TextEncoder().encode(signedText(method, path, t)))) ? 'valid' : 'invalid';
  } catch {
    return 'invalid';
  }
}

// With an empty secret, importKey rejects and so does the promise.
export async function signWithBody(secret: string, method: string, path: string, body: Uint8Array, t: number = secondsNow()): Promise<string> {
  const text = signedText(method, path, t, await hashOf(body));
  const f = hex(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), new TextEncoder().encode(text)));
  return `t=${t},f=${f}`;
}

// Never rejects. Format, window and subtle.verify as in verifySignature, over the v2 text with the hash of the received bytes.
export async function verifySignatureWithBody(value: unknown, secret: string, method: string, path: string, body: Uint8Array, now: number = secondsNow()): Promise<SignatureVerification> {
  if (typeof value !== 'string') return 'invalid';
  const m = SIGNATURE_FORMAT.exec(value);
  if (m === null) return 'invalid';
  const t = Number(m[1]);
  if (Math.abs(now - t) > SIGNATURE_WINDOW_S) return 'invalid';
  try {
    const text = new TextEncoder().encode(signedText(method, path, t, await hashOf(body)));
    return (await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), hexBytes(m[2] ?? ''), text)) ? 'valid' : 'invalid';
  } catch {
    return 'invalid';
  }
}

// Outbound: app builds them, permissions validates them.
export interface VisibleQuery { readonly user: UserId | null; readonly summaries: readonly RequestSummary[] }
export interface AccessQuery { readonly access: Access; readonly user: UserId | null; readonly summary: RequestSummary }
// A request looked up by ID. summary null: the Manager does not have it; we still ask, so the access event is recorded.
export interface FieldQuery { readonly user: UserId | null; readonly requestId: string; readonly summary: RequestSummary | null }

function ownSummary(x: unknown): RequestSummary | undefined {
  const id = parseRequestId(object(x)?.id);
  return id === undefined ? undefined : summary(x, id);
}

export function visibleQuery(x: unknown): VisibleQuery | undefined {
  const o = object(x);
  if (o === undefined) return undefined;
  const user = o.user === null ? null : text(o.user);
  const summaries = map(o.summaries, ownSummary);
  if (user === undefined || summaries === undefined) return undefined;
  if (new Set(summaries.map((f) => f.id)).size !== summaries.length) return undefined;
  return { user, summaries };
}

export function accessQuery(x: unknown): AccessQuery | undefined {
  const o = object(x);
  if (o === undefined) return undefined;
  const access = ACCESSES.find((a) => a === o.access);
  const user = o.user === null ? null : text(o.user);
  const f = ownSummary(o.summary);
  if (access === undefined || user === undefined || f === undefined) return undefined;
  return { access, user, summary: f };
}

export function fieldQuery(x: unknown): FieldQuery | undefined {
  const o = object(x);
  if (o === undefined || Object.keys(o).length !== 3) return undefined;
  const user = o.user === null ? null : text(o.user);
  const requestId = parseRequestId(o.requestId);
  if (user === undefined || requestId === undefined) return undefined;
  if (o.summary === null) return { user, requestId, summary: null };
  const f = summary(o.summary, requestId);
  return f === undefined ? undefined : { user, requestId, summary: f };
}

// Return: permissions builds them, app validates them.
export type VisibleResponse = { readonly kind: 'ok'; readonly visible: readonly VisibleDecision[] };
export type AccessResponse = { readonly kind: 'allowed' } | { readonly kind: 'denied' };
export type FieldResponse = { readonly kind: 'ok'; readonly fields: readonly VisibleField[] };   // empty: sees nothing (the 404)

export function visibleResponse(x: unknown, requested: readonly RequestSummary[]): VisibleResponse | undefined {
  const o = object(x);
  if (o === undefined || o.kind !== 'ok' || Object.keys(o).length !== 2) return undefined;
  const xs = list(o.visible);
  if (xs === undefined) return undefined;
  const requests = new Set(requested.map((f) => f.id));
  const seen = new Set<string>();
  const visible: VisibleDecision[] = [];
  for (const x1 of xs) {
    const e = object(x1);
    if (e === undefined || Object.keys(e).length !== 3) return undefined;
    const id = text(e.id);
    const role = ROLES_ON_REQUEST.find((r) => r === e.role);
    const cs = map(e.fields, (c) => VISIBLE_FIELDS.find((k) => k === c));
    if (id === undefined || !requests.has(id) || seen.has(id) || role === undefined || role === 'other_employee' || cs === undefined) return undefined;   // decideVisible never returns other_employee
    if (cs.length === 0 || new Set<VisibleField>(cs).size !== cs.length) return undefined;
    seen.add(id);
    visible.push({ id, role, fields: cs });
  }
  return { kind: 'ok', visible };
}

export function accessResponse(x: unknown): AccessResponse | undefined {
  const o = object(x);
  if (o === undefined || Object.keys(o).length !== 1) return undefined;
  const kind = ACCESS_RESULTS.find((r) => r === o.kind);
  return kind === undefined ? undefined : { kind };
}

export function fieldResponse(x: unknown): FieldResponse | undefined {
  const o = object(x);
  if (o === undefined || o.kind !== 'ok' || Object.keys(o).length !== 2) return undefined;
  const cs = map(o.fields, (c) => VISIBLE_FIELDS.find((k) => k === c));
  if (cs === undefined || new Set<VisibleField>(cs).size !== cs.length) return undefined;
  return { kind: 'ok', fields: cs };
}

// The people registry: permissions builds it, app validates it. Key by key, nothing extra.
export type PeopleResponse = { readonly kind: 'ok'; readonly people: readonly User[] };

function person(x: unknown): User | undefined {
  const o = object(x);
  if (o === undefined) return undefined;
  const id = text(o.id); const email = text(o.email); const name = text(o.name);
  const role = ROLES.find((r) => r === o.role);
  if (id === undefined || id === '' || email === undefined || !email.includes('@') || name === undefined || role === undefined) return undefined;
  const base = { id, email, name };
  switch (role) {
    case 'admin': return Object.keys(o).length === 4 ? { ...base, role } : undefined;
    case 'legal': {
      const task = TRACKS.find((r) => r === o.task);
      return task !== undefined && Object.keys(o).length === 5 ? { ...base, role, task } : undefined;
    }
    case 'requester': {
      const area = o.area === 'purchasing' || o.area === 'sales' ? o.area : undefined;
      return area !== undefined && Object.keys(o).length === 5 ? { ...base, role, area } : undefined;
    }
    case 'employee':
      return o.area === 'other' && Object.keys(o).length === 5 ? { ...base, role, area: 'other' } : undefined;
  }
}

export function peopleResponse(x: unknown): PeopleResponse | undefined {
  const o = object(x);
  if (o === undefined || o.kind !== 'ok' || Object.keys(o).length !== 2) return undefined;
  const people = map(o.people, person);
  if (people === undefined || new Set(people.map((p) => p.id)).size !== people.length) return undefined;
  return { kind: 'ok', people };
}
