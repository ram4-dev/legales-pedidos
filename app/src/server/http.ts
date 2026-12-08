import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { CHANNELS, isLegal } from '../contract/index.ts';
import type { PermissionsDecider, EventSource, PermissionsEvent, User } from '../contract/index.ts';
import { createCircuit } from './circuit.ts';
import type { Directory } from './directory.ts';
import type { LegalAction, SimulatedFile, Circuit, SimulatedMessage, ActionResult } from './circuit.ts';
import { VERSION_CAP } from './circuit.ts';
import { createClock } from './clock.ts';

export interface ServerOptions {
  readonly port: number;
  readonly permissions: EventSource<PermissionsEvent>;        // the access events, read by Audit and Metrics
  readonly decider: PermissionsDecider;                     // decides what each user sees of each request; main.ts uses httpDecider
  readonly people: Directory;                         // copy of the people registry from the permissions API
  readonly clock?: () => string;
  readonly demoInbox?: string;
  readonly notify?: (line: string) => void;
}
export interface RunningServer { readonly port: number; close(): Promise<void> }

export const UNEXPECTED_NOTICE = 'app: unexpected error';
export const JSON_LIMIT = 16 * 1024;
export const VERSION_LIMIT = 1_500_000;

const BODY_404 = Buffer.from(JSON.stringify({ error: 'not found' }));
const BODY_500 = Buffer.from(JSON.stringify({ error: 'internal error' }));

function json(res: ServerResponse, status: number, body: Buffer): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
  });
  res.end(body);
}
export const replyJson = (res: ServerResponse, status: number, value: unknown): void => { json(res, status, Buffer.from(JSON.stringify(value))); };

// The only denial response: every branch goes through here.
export const notFound = (res: ServerResponse): void => { json(res, 404, BODY_404); };

// Capped JSON body: over the limit -> 'too_large' without parsing; invalid -> 'invalid_json'.
export async function readJson(req: IncomingMessage, limit: number = JSON_LIMIT): Promise<{ ok: true; value: unknown } | { ok: false; error: 'too_large' | 'invalid_json' }> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const t of req) {
    const b = t as Buffer;
    total += b.length;
    // Past the cap it keeps reading without storing: cutting the connection mid-upload reaches the client as ECONNRESET.
    if (total <= limit) chunks.push(b);
  }
  if (total > limit) return { ok: false, error: 'too_large' };
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown };
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
}

// `X-User` is the exact id; repeated, uppercase or unknown does not resolve.
export function identity(req: IncomingMessage, people: Directory): User | undefined {
  const x = req.headers['x-user'];
  return typeof x === 'string' ? people.person(x) : undefined;
}

const publicDir = (u: User): Record<string, string> =>
  isLegal(u) ? { id: u.id, name: u.name, role: u.role, task: u.task } : { id: u.id, name: u.name, role: u.role };

const ACTIONS: readonly string[] = ['escalate', 'mark_ready', 'complete'];
const REQUEST_ID = /^P-\d{4,}$/;
const SENT_PATH = /^\/api\/simulator\/sent\/(m-\d+)$/;
const ATTACHMENT_PATH = /^\/api\/attachments\/(P-\d{4,})\/(\d{1,3})$/;
const DELIVERY_PATH = /^\/api\/deliveries\/(P-\d{4,})$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const validCommandId = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 100;

function actionResult(res: ServerResponse, r: ActionResult): void {
  if (r.kind === 'not_found') notFound(res);
  else if (r.kind === 'error') {
    const status = r.error === 'empty_content' ? 400 : r.error === 'too_large' ? 413 : 409;
    replyJson(res, status, r);
  } else replyJson(res, 200, r);
}

async function loadDemo(req: IncomingMessage, res: ServerResponse, circuit: Circuit): Promise<void> {
  const l = await readJson(req);
  if (!l.ok) { replyJson(res, l.error === 'too_large' ? 413 : 400, { kind: 'error', error: l.error }); return; }
  if (!isObject(l.value) || (l.value['file'] !== undefined && typeof l.value['file'] !== 'string')) { error400(res, 'invalid_json'); return; }
  const r = await circuit.loadDemo(l.value['file']);
  if (r.kind === 'not_found') notFound(res);
  else replyJson(res, 200, { processed: r.processed, repeated: r.repeated, errors: r.errors });
}

async function legalAction(req: IncomingMessage, res: ServerResponse, u: User, circuit: Circuit): Promise<void> {
  if (!isLegal(u)) { notFound(res); return; }
  const l = await readJson(req);
  if (!l.ok) { replyJson(res, l.error === 'too_large' ? 413 : 400, { kind: 'error', error: l.error }); return; }
  const b = l.value;
  if (!isObject(b) || !validCommandId(b['commandId']) || typeof b['type'] !== 'string' || !ACTIONS.includes(b['type'])
    || typeof b['requestId'] !== 'string' || !REQUEST_ID.test(b['requestId'])) { error400(res, 'invalid_json'); return; }
  actionResult(res, await circuit.action(u, { commandId: b['commandId'], type: b['type'] as LegalAction, requestId: b['requestId'] }));
}

async function legalVersion(req: IncomingMessage, res: ServerResponse, u: User, circuit: Circuit): Promise<void> {
  if (!isLegal(u)) { notFound(res); return; }
  const l = await readJson(req, VERSION_LIMIT);
  if (!l.ok) { replyJson(res, l.error === 'too_large' ? 413 : 400, { kind: 'error', error: l.error }); return; }
  const b = l.value;
  if (!isObject(b) || !validCommandId(b['commandId']) || typeof b['requestId'] !== 'string' || !REQUEST_ID.test(b['requestId'])
    || typeof b['contentBase64'] !== 'string' || !BASE64.test(b['contentBase64'])) { error400(res, 'invalid_json'); return; }
  actionResult(res, await circuit.uploadVersion(u, {
    commandId: b['commandId'], requestId: b['requestId'], content: Buffer.from(b['contentBase64'], 'base64'),
  }));
}

const error400 = (res: ServerResponse, error: string): void => { replyJson(res, 400, { kind: 'error', error }); };

// `attachments`: up to 5 files { name, mimeType?, base64 }, together no more than 1 MB decoded.
function readAttachments(v: unknown): readonly SimulatedFile[] | 'invalid_json' | 'empty_content' | 'too_large' {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 5) return 'invalid_json';
  const list: SimulatedFile[] = [];
  let total = 0;
  for (const a of v as unknown[]) {
    if (!isObject(a)) return 'invalid_json';
    const { name, mimeType, base64 } = a;
    if (typeof name !== 'string' || name.length > 200 || typeof base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
      || (mimeType !== undefined && (typeof mimeType !== 'string' || mimeType.length > 100))) return 'invalid_json';
    const content = Uint8Array.from(Buffer.from(base64, 'base64'));
    if (content.length === 0) return 'empty_content';
    total += content.length;
    if (total > VERSION_CAP) return 'too_large';
    list.push({ name, mimeType: typeof mimeType === 'string' ? mimeType : '', content });
  }
  return list;
}

// Download with a name that travels safely in the header: an ASCII fallback and the real name in UTF-8.
function download(res: ServerResponse, name: string, content: Uint8Array): void {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  res.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'content-length': String(content.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  });
  res.end(content);
}

async function sendMessage(req: IncomingMessage, res: ServerResponse, u: User, circuit: Circuit): Promise<void> {
  if (u.role === 'admin') { notFound(res); return; }
  // With attachments the body can reach 1.5 MiB; the message text is still capped at 16 KiB.
  const l = await readJson(req, VERSION_LIMIT);
  if (!l.ok) {
    if (l.error === 'too_large') replyJson(res, 413, { kind: 'error', error: 'too_large' });
    else error400(res, 'invalid_json');
    return;
  }
  const b = l.value;
  if (typeof b !== 'object' || b === null || Array.isArray(b)) { error400(res, 'invalid_json'); return; }
  const { channel, subject, body, repliesTo, attachments } = b as Record<string, unknown>;
  if (typeof channel !== 'string' || !(CHANNELS as readonly string[]).includes(channel)) { error400(res, 'invalid_channel'); return; }
  if (typeof body !== 'string' || (subject !== undefined && (typeof subject !== 'string' || subject.length > 200))
    || (repliesTo !== undefined && typeof repliesTo !== 'string')) { error400(res, 'invalid_json'); return; }
  if (Buffer.byteLength(body) + Buffer.byteLength(typeof subject === 'string' ? subject : '') > JSON_LIMIT) {
    replyJson(res, 413, { kind: 'error', error: 'too_large' });
    return;
  }
  const files = readAttachments(attachments);
  if (files === 'invalid_json' || files === 'empty_content') { error400(res, files); return; }
  if (files === 'too_large') { replyJson(res, 413, { kind: 'error', error: 'too_large' }); return; }
  const m: SimulatedMessage = {
    channel: channel as SimulatedMessage['channel'], body,
    ...(subject === undefined ? {} : { subject: subject as string }),
    ...(repliesTo === undefined ? {} : { repliesTo: repliesTo as string }),
    ...(files.length === 0 ? {} : { files }),
  };
  const r = await circuit.receive(u, m);
  if (r.kind === 'not_found') notFound(res);
  else if (r.kind === 'error') error400(res, r.error);
  else replyJson(res, 200, { requestId: r.requestId, message: r.message });
}

// The public queries of a request. Permissions decides what is visible; every failure is the single 404, never a 500.
const STATUS_PATH = /^\/requests\/(P-\d{4,})\/status$/;
const REQUEST_PATH = /^\/requests\/(P-\d{4,})$/;

async function publicQuery(req: IncomingMessage, res: ServerResponse, path: string, circuit: Circuit, notify: (line: string) => void, people: Directory): Promise<void> {
  const statusId = STATUS_PATH.exec(path)?.[1];
  const requestId = REQUEST_PATH.exec(path)?.[1];
  if (req.method !== 'GET' || (statusId === undefined && requestId === undefined)) { notFound(res); return; }
  const user = identity(req, people)?.id ?? null;
  try {
    const r = statusId !== undefined ? await circuit.status(user, statusId) : await circuit.request(user, requestId ?? '');
    if (r === undefined) notFound(res); else replyJson(res, 200, r);
  } catch {
    notify(UNEXPECTED_NOTICE);
    if (!res.headersSent) notFound(res);
  }
}

async function reply(req: IncomingMessage, res: ServerResponse, circuit: Circuit, notify: (line: string) => void, people: Directory): Promise<void> {
  try {
    const path = (req.url ?? '').split('?', 1)[0] ?? '';
    await people.update();   // HTTP to permissions, before taking the queue
    const query = new URLSearchParams((req.url ?? '').split('?').slice(1).join('?'));
    if (path.startsWith('/requests/')) { await publicQuery(req, res, path, circuit, notify, people); return; }
    if (req.method === 'GET' && path === '/api/users') {
      replyJson(res, 200, people.list().map(publicDir));
      return;
    }
    if (path.startsWith('/api/')) {
      const u = identity(req, people);
      if (u === undefined) { notFound(res); return; }
      if (req.method === 'POST' && path === '/api/simulator/messages') { await sendMessage(req, res, u, circuit); return; }
      if (req.method === 'GET' && path === '/api/simulator/sent') { replyJson(res, 200, await circuit.sent(u)); return; }
      if (req.method === 'GET' && path === '/api/simulator/demo') { replyJson(res, 200, await circuit.demoFiles()); return; }
      if (req.method === 'POST' && path === '/api/simulator/demo') { await loadDemo(req, res, circuit); return; }
      if (req.method === 'GET' && path === '/api/notifications') { replyJson(res, 200, await circuit.notifications(u)); return; }
      if (req.method === 'GET' && path === '/api/audit') {
        const a = await circuit.audit(u, query.get('requestId') ?? undefined);
        if (a === undefined) notFound(res); else replyJson(res, 200, a);
        return;
      }
      if (req.method === 'GET' && path === '/api/metrics') {
        const m = await circuit.metrics(u);
        if (m === undefined) notFound(res); else replyJson(res, 200, m);
        return;
      }
      if (req.method === 'GET' && path === '/api/legal/board') {
        const t = await circuit.board(u);
        if (t === undefined) notFound(res); else replyJson(res, 200, t);
        return;
      }
      if (req.method === 'POST' && path === '/api/legal/actions') { await legalAction(req, res, u, circuit); return; }
      if (req.method === 'POST' && path === '/api/legal/versions') { await legalVersion(req, res, u, circuit); return; }
      const delivery = DELIVERY_PATH.exec(path)?.[1];
      if (req.method === 'GET' && delivery !== undefined) {
        const e = await circuit.delivery(u, delivery);
        if (e === undefined) { notFound(res); return; }
        res.writeHead(200, {
          'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${e.name}"`,
          'content-length': String(e.content.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        });
        res.end(e.content);
        return;
      }
      const sent = SENT_PATH.exec(path)?.[1];
      if (req.method === 'GET' && sent !== undefined) {
        const t = await circuit.sentText(u, sent);
        if (t === undefined) { notFound(res); return; }
        const body = Buffer.from(t);
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': String(body.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(body);
        return;
      }
      const att = ATTACHMENT_PATH.exec(path);
      if (req.method === 'GET' && att !== null) {
        const a = await circuit.attachment(u, att[1] ?? '', Number(att[2]));
        if (a === undefined) { notFound(res); return; }
        download(res, a.name, a.content);
        return;
      }
      if (req.method === 'GET' && path === '/api/my-requests') { replyJson(res, 200, await circuit.myRequests(u)); return; }
    }
    notFound(res);
  } catch {
    notify(UNEXPECTED_NOTICE);
    if (!res.headersSent) json(res, 500, BODY_500);
  }
}

const notifyByDefault = (line: string): void => { process.stderr.write(`${line}\n`); };

export function start(o: ServerOptions): Promise<RunningServer> {
  const notify = o.notify ?? notifyByDefault;
  const circuit = createCircuit({
    clock: o.clock ?? createClock(),
    demoInbox: o.demoInbox ?? fileURLToPath(new URL('../../src/intake/fixtures/demo-inbox', import.meta.url)),
    permissions: o.permissions,
    decider: o.decider,
    people: o.people,
  });
  const server = createServer((req, res) => { void reply(req, res, circuit, notify, o.people); });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve({
        port: (server.address() as AddressInfo).port,
        close: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
      });
    });
  });
}
