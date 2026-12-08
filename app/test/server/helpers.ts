import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { httpDecider, httpEventSource } from '../../src/contract/index.ts';
import { DIRECTORY, USERS, visibleFields, decideVisible, canAccess, userById } from '../fake-permissions.ts';
import type { PermissionsDecider, EventSource, PermissionsEvent } from '../../src/contract/index.ts';
import { createClock } from '../../src/server/clock.ts';
import { start } from '../../src/server/http.ts';
import type { RunningServer } from '../../src/server/http.ts';

export const FIXED_CLOCK = '2026-12-06T12:00:00.000Z';
// Estrictamente creciente desde una fecha fija: los tests no dependen de la hora real.
export const fixedClock = (): (() => string) => createClock(() => Date.parse(FIXED_CLOCK));

export const TRAPS = {
  subject: 'subject-trap-7f3a',
  body: 'body-trap-7f3a',
} as const;

export const T_INC = 'Necesito un NDA';
export const T_RESP = 'Es con Acme SA para evaluar integracion';

export interface Response { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly text: string }

export const newSecret = (): string => randomBytes(32).toString('hex');
const NO_PERMISSIONS: EventSource<PermissionsEvent> = { readSince: () => Promise.reject(new Error('sin permisos')) };

// Las reglas del contrato en memoria: lo que antes decidía app. Los tests sí pueden importar las reglas.
export const MEMORY_DECIDER: PermissionsDecider = {
  visible: async (user, summaries) => decideVisible(user === null ? undefined : userById(user), summaries),
  access: async (a, user, summary) => canAccess(a, user === null ? undefined : userById(user), summary),
  fields: async (user, _id, summary) => visibleFields(user === null ? undefined : userById(user), summary),
};
export const DOWN_DECIDER: PermissionsDecider = { visible: async () => [], access: async () => 'denied', fields: async () => [] };
// Un decisor que delega en otro que se puede cambiar en medio del test.
export function changeableDecider(initial: PermissionsDecider): { readonly decider: PermissionsDecider; use(d: PermissionsDecider): void } {
  let current = initial;
  return {
    decider: { visible: (u, f) => current.visible(u, f), access: (a, u, f) => current.access(a, u, f), fields: (u, id, f) => current.fields(u, id, f) },
    use: (d) => { current = d; },
  };
}

// app en este proceso, sin API de permisos: /api/auditoria y /api/metricas dan 500. Decide con las reglas en memoria.
export async function launch(o: { readonly decider?: PermissionsDecider } = {}): Promise<RunningServer> {
  return start({ people: DIRECTORY, port: 0, clock: fixedClock(), notify: () => {}, permissions: NO_PERMISSIONS, decider: o.decider ?? MEMORY_DECIDER });
}

const PERMISSIONS_MAIN = fileURLToPath(new URL('../../../permissions-api/src/main.ts', import.meta.url));

export interface WithPermissions extends RunningServer {
  readonly permissions: number;
  readonly deciderNotices: readonly string[];   // lo que avisó decisorHttp
  cutPermissions(): Promise<void>;             // termina el proceso hijo; cerrar() sigue funcionando
}

// Lanza la API de permisos real (`node api-permisos/src/main.ts`) y espera su línea de arranque.
export async function spawnPermissions(secret: string, requestPort = 0): Promise<{ port: number; finish(): Promise<void> }> {
  const child = spawn(process.execPath, [PERMISSIONS_MAIN], {
    env: { ...process.env, PORT: String(requestPort), SERVICES_SECRET: secret }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = ''; let stderr = '';
  child.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const closed = new Promise<void>((r) => { child.once('close', () => { r(); }); });
  const port = await new Promise<number>((resolve, reject) => {
    child.stdout.on('data', (t: Buffer) => {
      stdout += t.toString('utf8');
      const m = /^permissions-api listening on http:\/\/127\.0\.0\.1:(\d+)\n/.exec(stdout);
      if (m !== null) resolve(Number(m[1]));
    });
    child.once('close', () => { reject(new Error(`api-permisos terminó antes de escuchar: ${stderr}`)); });
  });
  return { port, finish: () => { if (child.exitCode === null) child.kill(); return closed; } };
}

// app en este proceso y la API de permisos real como proceso hijo, con el mismo secreto. Todo se le pide a app.
// app decide con el proceso real: el decisor arranca caído y se conecta cuando se sabe el puerto del hijo.
export async function launchWithPermissions(): Promise<WithPermissions> {
  const secret = newSecret();
  let source = NO_PERMISSIONS;
  const deciderNotices: string[] = [];
  const decider = changeableDecider(DOWN_DECIDER);
  const app = await start({ people: DIRECTORY, port: 0, clock: fixedClock(), notify: () => {}, permissions: { readSince: (d) => source.readSince(d) }, decider: decider.decider });
  try {
    const p = await spawnPermissions(secret);
    const destination = { url: `http://127.0.0.1:${p.port}`, secret };
    source = httpEventSource(destination);
    decider.use(httpDecider(destination, (l) => { deciderNotices.push(l); }));
    return {
      port: app.port, permissions: p.port, deciderNotices,
      cutPermissions: p.finish,
      close: async () => { await p.finish(); await app.close(); },
    };
  } catch (e) {
    await app.close();
    throw e;
  }
}

export interface Request {
  readonly method?: string;
  readonly path: string;
  readonly xUser?: string | readonly string[];
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

// node:http y no fetch: permite repetir cabeceras y mandar rutas sin normalizar.
export function request(port: number, p: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | string[]> = { ...p.headers };
    if (p.xUser !== undefined) headers['x-user'] = typeof p.xUser === 'string' ? p.xUser : [...p.xUser];
    const body = p.body === undefined ? undefined : JSON.stringify(p.body);
    if (body !== undefined) headers['content-type'] = 'application/json';
    const req = httpRequest({ host: '127.0.0.1', port: port, method: p.method ?? 'GET', path: p.path, headers: headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (t: Buffer) => chunks.push(t));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

// Atajo: manda un mensaje como `usuario` y devuelve el JSON de la respuesta.
export async function send(port: number, user: string, body: Record<string, unknown>): Promise<Response & { json: Record<string, string> }> {
  const r = await request(port, { method: 'POST', path: '/api/simulator/messages', xUser: user, body });
  return { ...r, json: JSON.parse(r.text) as Record<string, string> };
}

export const json = (r: Response): Record<string, unknown> => JSON.parse(r.text) as Record<string, unknown>;

export function action(port: number, user: string, commandId: string, type: string, requestId: string): Promise<Response> {
  return request(port, { method: 'POST', path: '/api/legal/actions', xUser: user, body: { commandId, type, requestId } });
}

export function upload(port: number, user: string, commandId: string, requestId: string, content: Uint8Array | string): Promise<Response> {
  const contentBase64 = typeof content === 'string' ? Buffer.from(content).toString('base64') : Buffer.from(content).toString('base64');
  return request(port, { method: 'POST', path: '/api/legal/versions', xUser: user, body: { commandId, requestId, contentBase64 } });
}

export interface BoardRow { readonly id: string; readonly status?: string }
export interface JsonBoard {
  readonly incomplete: readonly BoardRow[]; readonly mine: readonly BoardRow[];
}

export async function board(port: number, user: string): Promise<JsonBoard> {
  const r = await request(port, { path: '/api/legal/board', xUser: user });
  assert.equal(r.status, 200);
  return JSON.parse(r.text) as JsonBoard;
}

// Lo que el despacho le asignó a cada persona de Legales (sus «mios»), por id de persona.
export const LEGAL = ['carla', 'pablo', 'julia', 'tomas'] as const;
export async function assigned(port: number): Promise<Record<string, string[]>> {
  const r: Record<string, string[]> = {};
  for (const u of LEGAL) r[u] = (await board(port, u)).mine.map((f) => f.id);
  return r;
}
export async function inBoard(port: number): Promise<number> {
  return Object.values(await assigned(port)).flat().length + (await board(port, 'carla')).incomplete.length;
}

// T-INC y T-RESP de Laura; el despacho se lo asigna a Carla, que sube un borrador, marca listo y completa. Devuelve el ID.
export async function basicFlow(port: number): Promise<string> {
  const a = await send(port, 'laura', { channel: 'chat', body: T_INC });
  await send(port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
  const id = a.json['requestId'] ?? '';
  assert.deepEqual((await board(port, 'carla')).mine.map((f) => f.id), [id]);
  assert.equal((await upload(port, 'carla', 'fb-2', id, 'borrador ficticio')).status, 200);
  for (const [type, commandId] of [['mark_ready', 'fb-3'], ['complete', 'fb-4']] as const) {
    assert.equal((await action(port, 'carla', commandId, type, id)).status, 200, type);
  }
  return id;
}

// Proceso hijo `node src/servidor/main.ts` de app.
export const MAIN = fileURLToPath(new URL('../../src/server/main.ts', import.meta.url));
export const CWD = fileURLToPath(new URL('../../', import.meta.url));

export interface Output { readonly code: number | null; readonly stdout: string; readonly stderr: string }

export async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// Lanza main.ts sobre el entorno de este proceso (una variable en undefined se quita); `linea` es la primera línea de stdout.
export function spawnProcess(env: Readonly<Record<string, string | undefined>>): { finish: (kill?: boolean) => Promise<Output>; line: Promise<string> } {
  const complete: Record<string, string | undefined> = { ...process.env, ...env };
  for (const [k, v] of Object.entries(complete)) if (v === undefined) delete complete[k];
  const child = spawn(process.execPath, [MAIN], { cwd: CWD, env: complete });
  let stdout = ''; let stderr = '';
  child.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const line = new Promise<string>((resolve) => {
    child.stdout.on('data', (t: Buffer) => { stdout += t.toString('utf8'); if (stdout.includes('\n')) resolve(stdout); });
    child.on('close', () => { resolve(stdout); });
  });
  const closed = new Promise<Output>((resolve) => { child.on('close', (code) => { resolve({ code, stdout, stderr }); }); });
  return { line, finish: (kill = true) => { if (kill && child.exitCode === null) child.kill(); return closed; } };
}

