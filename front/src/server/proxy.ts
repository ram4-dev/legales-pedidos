import { request as requestHttp } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request as requestHttps } from 'node:https';

export type Service = 'app';
export interface Destination { readonly service: Service; readonly source: string }   // origen ya validado por entorno.ts

export const PROXY_TIME_MS = 15_000;   // hasta recibir las cabeceras del servicio
export const PROXY_NOTICES: Readonly<Record<Service, string>> = { app: 'front: app is not responding' };

const BODY_502 = Buffer.from(JSON.stringify({ error: 'service unavailable' }));
const FROM_JUMP: ReadonlySet<string> = new Set(['connection', 'keep-alive', 'transfer-encoding']);
const PASS: ReadonlySet<string> = new Set(['x-user', 'content-type', 'content-length']);

// Pares [nombre, valor] de rawHeaders que cumplen `pasa`, en el orden y la cantidad en que llegaron.
function raw(raw: readonly string[], passes: (name: string) => boolean): string[] {
  const r: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const name = raw[i] ?? '';
    if (passes(name.toLowerCase())) r.push(name, raw[i + 1] ?? '');
  }
  return r;
}

// Reenvía método, req.url crudo, cada copia de X-User, content-type, content-length y el cuerpo enmarcado; devuelve status, cabeceras y cuerpo tal cual.
// Sin conexión o sin cabeceras a tiempo: 502 fijo y una línea fija. Cortado a mitad del cuerpo: se corta la respuesta. Si corta el cliente: nada.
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
    // La lista plana, como rawHeaders, para que viajen todas las copias de X-User. Con lista, node:http no pone Host solo.
    // Un cuerpo chunked sale chunked con cualquier método: node:http no lo enmarca solo en GET, DELETE u OPTIONS y el servicio lo leería como otro pedido.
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
  // Si cerró el cliente, el servicio no falló: se corta la salida sin línea ni 502.
  res.on('close', () => {
    if (res.writableFinished) return;
    resolved = true;
    clearTimeout(clock);
    output.destroy();
  });
  req.pipe(output);
}
