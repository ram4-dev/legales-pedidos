import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, request as httpRequest } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { start } from '../src/server/http.ts';
import type { RunningServer } from '../src/server/http.ts';

export interface Response { readonly status: number; readonly headers: Record<string, string | string[] | undefined>; readonly raw: readonly string[]; readonly body: Buffer; readonly text: string }

export interface Request {
  readonly method?: string;
  readonly path: string;
  readonly xUser?: string | readonly string[];
  readonly body?: unknown;
}

// node:http y no fetch: permite repetir cabeceras y mandar rutas sin normalizar.
export function request(port: number, p: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | string[]> = {};
    if (p.xUser !== undefined) headers['x-user'] = typeof p.xUser === 'string' ? p.xUser : [...p.xUser];
    const body = p.body === undefined ? undefined : JSON.stringify(p.body);
    if (body !== undefined) headers['content-type'] = 'application/json';
    const req = httpRequest({ host: '127.0.0.1', port: port, method: p.method ?? 'GET', path: p.path, headers: headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (t: Buffer) => chunks.push(t));
      res.on('error', reject);
      res.on('end', () => {
        const b = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, headers: res.headers, raw: res.rawHeaders, body: b, text: b.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

export async function freePort(): Promise<number> {
  const s = createTcpServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// Lo que recibió un servicio falso: método, ruta cruda, rawHeaders y cuerpo.
export interface Received { readonly method: string; readonly path: string; readonly raw: readonly string[]; readonly body: Buffer }
export interface Fake { readonly url: string; readonly received: Received[]; close(): Promise<void> }

// Un servicio falso en 127.0.0.1 que registra cada pedido y contesta con `responder`.
export async function fakeService(reply: (r: Received, res: ServerResponse) => void): Promise<Fake> {
  const received: Received[] = [];
  const server: Server = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (t: Buffer) => chunks.push(t));
    req.on('end', () => {
      const r = { method: req.method ?? '', path: req.url ?? '', raw: req.rawHeaders, body: Buffer.concat(chunks) };
      received.push(r);
      reply(r, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    received,
    close: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
  };
}

// El front en este proceso, apuntado a `app`. `avisos` junta lo que escribiría en stderr.
export async function launch(app: string, proxyTimeMs?: number): Promise<RunningServer & { readonly notices: string[] }> {
  const notices: string[] = [];
  const s = await start({ port: 0, app, notify: (l) => { notices.push(l); }, ...(proxyTimeMs === undefined ? {} : { proxyTimeMs }) });
  return { ...s, notices };
}

export const CWD = fileURLToPath(new URL('../', import.meta.url));
export interface Output { readonly code: number | null; readonly stdout: string; readonly stderr: string }

// Lanza un .ts de front/src (o una ruta absoluta) sobre el entorno de este proceso (una variable en undefined se quita).
// `lineas(n)` resuelve con stdout cuando llegó la n-ésima línea, o cuando el proceso terminó.
export function spawnProcess(file: string, env: Readonly<Record<string, string | undefined>>): {
  lines: (n: number) => Promise<string>; finish: (signal?: NodeJS.Signals | null) => Promise<Output>; pid: number | undefined;
} {
  const complete: Record<string, string | undefined> = { ...process.env, ...env };
  for (const [k, v] of Object.entries(complete)) if (v === undefined) delete complete[k];
  const path = isAbsolute(file) ? file : fileURLToPath(new URL(`../src/${file}`, import.meta.url));
  const child = spawn(process.execPath, [path], { cwd: CWD, env: complete });
  let stdout = ''; let stderr = '';
  const waiting: { n: number; resolve: (s: string) => void }[] = [];
  const review = (end: boolean): void => {
    for (const e of [...waiting]) {
      if (end || stdout.split('\n').length - 1 >= e.n) { e.resolve(stdout); waiting.splice(waiting.indexOf(e), 1); }
    }
  };
  child.stdout.on('data', (t: Buffer) => { stdout += t.toString('utf8'); review(false); });
  child.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const closed = new Promise<Output>((resolve) => { child.on('close', (code) => { review(true); resolve({ code, stdout, stderr }); }); });
  return {
    pid: child.pid,
    lines: (n) => new Promise((resolve) => { waiting.push({ n, resolve }); review(child.exitCode !== null); }),
    finish: (signal = 'SIGTERM') => { if (signal !== null && child.exitCode === null) child.kill(signal); return closed; },
  };
}
