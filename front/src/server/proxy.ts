import { request as requestHttp } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request as requestHttps } from 'node:https';

export type Service = 'app';
export interface Destination { readonly service: Service; readonly source: string }   // origin already validated by env.ts

export const PROXY_TIME_MS = 15_000;   // until the service's headers arrive
export const PROXY_NOTICES: Readonly<Record<Service, string>> = { app: 'front: app is not responding' };

const BODY_502 = Buffer.from(JSON.stringify({ error: 'service unavailable' }));
const FROM_JUMP: ReadonlySet<string> = new Set(['connection', 'keep-alive', 'transfer-encoding']);
const PASS: ReadonlySet<string> = new Set(['x-user', 'content-type', 'content-length']);

// [name, value] pairs from rawHeaders that satisfy `passes`, in the order and number they arrived.
function raw(raw: readonly string[], passes: (name: string) => boolean): string[] {
  const r: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const name = raw[i] ?? '';
    if (passes(name.toLowerCase())) r.push(name, raw[i + 1] ?? '');
  }
  return r;
}

// Forwards method, raw req.url, every copy of X-User, content-type, content-length and the framed body; returns status, headers and body as is.
// No connection or no headers in time: fixed 502 and a fixed line. Cut off mid-body: the response is cut. If the client cuts off: nothing.
export function resend(req: IncomingMessage, res: ServerResponse, d: Destination, notify: (line: string) => void, timeMs: number = PROXY_TIME_MS): void {
  const u = new URL(d.source);
  const request = u.protocol === 'https:' ? requestHttps : requestHttp;
  let resolved = false;
  const fail = (): void => {
    if (resolved) return;
    resolved = true;
    clearTimeout(clock);
    output.destroy();
    notify(PROXY_NOTICES[d.service]);
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(BODY_502.length), 'cache-control': 'no-store' });
    res.end(BODY_502);
  };
  const output = request({
    host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port, method: req.method, path: req.url,
    // The flat list, like rawHeaders, so every copy of X-User is sent. With a list, node:http does not add Host on its own.
    // A chunked body goes out chunked whatever the method: node:http does not frame it on its own for GET, DELETE or OPTIONS, and the service would read it as another request.
    headers: ['host', u.host, ...raw(req.rawHeaders, (n) => PASS.has(n)), ...(req.headers['transfer-encoding'] === undefined ? [] : ['transfer-encoding', 'chunked'])],
  }, (entry) => {
    if (resolved) { entry.destroy(); return; }
    resolved = true;
    clearTimeout(clock);
    res.writeHead(entry.statusCode ?? 502, raw(entry.rawHeaders, (n) => !FROM_JUMP.has(n)));
    entry.on('error', () => { res.destroy(); });
    entry.on('close', () => { if (!entry.complete) res.destroy(); });
    entry.pipe(res);
  });
  const clock = setTimeout(fail, timeMs);
  output.on('error', fail);
  // If the client closed, the service did not fail: the outgoing request is cut with no line and no 502.
  res.on('close', () => {
    if (res.writableFinished) return;
    resolved = true;
    clearTimeout(clock);
    output.destroy();
  });
  req.pipe(output);
}
