import { request as requestHttp } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request as requestHttps } from 'node:https';

export type Servicio = 'app' | 'permisos';
export interface Destino { readonly servicio: Servicio; readonly origen: string }   // origen ya validado por entorno.ts

export const TIEMPO_PROXY_MS = 15_000;   // hasta recibir las cabeceras del servicio
export const AVISOS_PROXY: Readonly<Record<Servicio, string>> = { app: 'front: app no responde', permisos: 'front: permisos no responde' };

const CUERPO_502 = Buffer.from(JSON.stringify({ error: 'servicio no disponible' }));
const DE_SALTO: ReadonlySet<string> = new Set(['connection', 'keep-alive', 'transfer-encoding']);
const PASAN: ReadonlySet<string> = new Set(['x-user', 'content-type', 'content-length']);

// Pares [nombre, valor] de rawHeaders que cumplen `pasa`, en el orden y la cantidad en que llegaron.
function crudas(raw: readonly string[], pasa: (nombre: string) => boolean): string[] {
  const r: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const nombre = raw[i] ?? '';
    if (pasa(nombre.toLowerCase())) r.push(nombre, raw[i + 1] ?? '');
  }
  return r;
}

// Reenvía método, req.url crudo, cada copia de X-User, content-type, content-length y el cuerpo enmarcado; devuelve status, cabeceras y cuerpo tal cual.
// Sin conexión o sin cabeceras a tiempo: 502 fijo y una línea fija. Cortado a mitad del cuerpo: se corta la respuesta. Si corta el cliente: nada.
export function reenviar(req: IncomingMessage, res: ServerResponse, d: Destino, avisar: (linea: string) => void, tiempoMs: number = TIEMPO_PROXY_MS): void {
  const u = new URL(d.origen);
  const pedir = u.protocol === 'https:' ? requestHttps : requestHttp;
  let resuelto = false;
  const fallar = (): void => {
    if (resuelto) return;
    resuelto = true;
    clearTimeout(reloj);
    salida.destroy();
    avisar(AVISOS_PROXY[d.servicio]);
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(CUERPO_502.length), 'cache-control': 'no-store' });
    res.end(CUERPO_502);
  };
  const salida = pedir({
    host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port, method: req.method, path: req.url,
    // La lista plana, como rawHeaders, para que viajen todas las copias de X-User. Con lista, node:http no pone Host solo.
    // Un cuerpo chunked sale chunked con cualquier método: node:http no lo enmarca solo en GET, DELETE u OPTIONS y el servicio lo leería como otro pedido.
    headers: ['host', u.host, ...crudas(req.rawHeaders, (n) => PASAN.has(n)), ...(req.headers['transfer-encoding'] === undefined ? [] : ['transfer-encoding', 'chunked'])],
  }, (entrada) => {
    if (resuelto) { entrada.destroy(); return; }
    resuelto = true;
    clearTimeout(reloj);
    res.writeHead(entrada.statusCode ?? 502, crudas(entrada.rawHeaders, (n) => !DE_SALTO.has(n)));
    entrada.on('error', () => { res.destroy(); });
    entrada.on('close', () => { if (!entrada.complete) res.destroy(); });
    entrada.pipe(res);
  });
  const reloj = setTimeout(fallar, tiempoMs);
  salida.on('error', fallar);
  // Si cerró el cliente, el servicio no falló: se corta la salida sin línea ni 502.
  res.on('close', () => {
    if (res.writableFinished) return;
    resuelto = true;
    clearTimeout(reloj);
    salida.destroy();
  });
  req.pipe(salida);
}
