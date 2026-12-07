import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, request } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer as crearServidorTcp } from 'node:net';
import type { AddressInfo } from 'node:net';
import { iniciar } from '../src/servidor/http.ts';
import type { Servidor } from '../src/servidor/http.ts';

export interface Respuesta { readonly status: number; readonly cabeceras: Record<string, string | string[] | undefined>; readonly crudas: readonly string[]; readonly cuerpo: Buffer; readonly texto: string }

export interface Pedido {
  readonly metodo?: string;
  readonly ruta: string;
  readonly xUser?: string | readonly string[];
  readonly cuerpo?: unknown;
}

// node:http y no fetch: permite repetir cabeceras y mandar rutas sin normalizar.
export function pedir(puerto: number, p: Pedido): Promise<Respuesta> {
  return new Promise((resolver, rechazar) => {
    const cabeceras: Record<string, string | string[]> = {};
    if (p.xUser !== undefined) cabeceras['x-user'] = typeof p.xUser === 'string' ? p.xUser : [...p.xUser];
    const cuerpo = p.cuerpo === undefined ? undefined : JSON.stringify(p.cuerpo);
    if (cuerpo !== undefined) cabeceras['content-type'] = 'application/json';
    const req = request({ host: '127.0.0.1', port: puerto, method: p.metodo ?? 'GET', path: p.ruta, headers: cabeceras }, (res) => {
      const trozos: Buffer[] = [];
      res.on('data', (t: Buffer) => trozos.push(t));
      res.on('error', rechazar);
      res.on('end', () => {
        const b = Buffer.concat(trozos);
        resolver({ status: res.statusCode ?? 0, cabeceras: res.headers, crudas: res.rawHeaders, cuerpo: b, texto: b.toString('utf8') });
      });
    });
    req.on('error', rechazar);
    req.end(cuerpo);
  });
}

export async function puertoLibre(): Promise<number> {
  const s = crearServidorTcp();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// Lo que recibió un servicio falso: método, ruta cruda, rawHeaders y cuerpo.
export interface Recibido { readonly metodo: string; readonly ruta: string; readonly crudas: readonly string[]; readonly cuerpo: Buffer }
export interface Falso { readonly url: string; readonly recibidos: Recibido[]; cerrar(): Promise<void> }

// Un servicio falso en 127.0.0.1 que registra cada pedido y contesta con `responder`.
export async function servicioFalso(responder: (r: Recibido, res: ServerResponse) => void): Promise<Falso> {
  const recibidos: Recibido[] = [];
  const server: Server = createServer((req: IncomingMessage, res) => {
    const trozos: Buffer[] = [];
    req.on('data', (t: Buffer) => trozos.push(t));
    req.on('end', () => {
      const r = { metodo: req.method ?? '', ruta: req.url ?? '', crudas: req.rawHeaders, cuerpo: Buffer.concat(trozos) };
      recibidos.push(r);
      responder(r, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    recibidos,
    cerrar: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
  };
}

// El front en este proceso, apuntado a `app` y `permisos`. `avisos` junta lo que escribiría en stderr.
export async function levantar(app: string, permisos: string, tiempoProxyMs?: number): Promise<Servidor & { readonly avisos: string[] }> {
  const avisos: string[] = [];
  const s = await iniciar({ puerto: 0, app, permisos, avisar: (l) => { avisos.push(l); }, ...(tiempoProxyMs === undefined ? {} : { tiempoProxyMs }) });
  return { ...s, avisos };
}

export const CWD = fileURLToPath(new URL('../', import.meta.url));
export interface Salida { readonly codigo: number | null; readonly stdout: string; readonly stderr: string }

// Lanza un .ts de front/src (o una ruta absoluta) sobre el entorno de este proceso (una variable en undefined se quita).
// `lineas(n)` resuelve con stdout cuando llegó la n-ésima línea, o cuando el proceso terminó.
export function lanzar(archivo: string, env: Readonly<Record<string, string | undefined>>): {
  lineas: (n: number) => Promise<string>; terminar: (senal?: NodeJS.Signals | null) => Promise<Salida>; pid: number | undefined;
} {
  const completo: Record<string, string | undefined> = { ...process.env, ...env };
  for (const [k, v] of Object.entries(completo)) if (v === undefined) delete completo[k];
  const ruta = isAbsolute(archivo) ? archivo : fileURLToPath(new URL(`../src/${archivo}`, import.meta.url));
  const hijo = spawn(process.execPath, [ruta], { cwd: CWD, env: completo });
  let stdout = ''; let stderr = '';
  const esperando: { n: number; resolver: (s: string) => void }[] = [];
  const revisar = (fin: boolean): void => {
    for (const e of [...esperando]) {
      if (fin || stdout.split('\n').length - 1 >= e.n) { e.resolver(stdout); esperando.splice(esperando.indexOf(e), 1); }
    }
  };
  hijo.stdout.on('data', (t: Buffer) => { stdout += t.toString('utf8'); revisar(false); });
  hijo.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const cerrado = new Promise<Salida>((resolver) => { hijo.on('close', (codigo) => { revisar(true); resolver({ codigo, stdout, stderr }); }); });
  return {
    pid: hijo.pid,
    lineas: (n) => new Promise((resolver) => { esperando.push({ n, resolver }); revisar(hijo.exitCode !== null); }),
    terminar: (senal = 'SIGTERM') => { if (senal !== null && hijo.exitCode === null) hijo.kill(senal); return cerrado; },
  };
}
