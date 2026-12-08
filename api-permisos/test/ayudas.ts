import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Dependencias } from '../src/consulta.ts';
import { escuchar } from '../src/http.ts';
import { RegistroAccesos } from '../src/registro.ts';

export const SECRETO_TEST = 'secreto-e2e-4b9d';
export const RELOJ_FIJO = '2026-12-06T12:00:00.000Z';
export const registroFijo = (): RegistroAccesos => new RegistroAccesos(() => RELOJ_FIJO);

export function depsFicticias(extra: Partial<Dependencias> = {}): { deps: Dependencias; registro: RegistroAccesos; avisos: string[] } {
  const avisos: string[] = [];
  const registro = registroFijo();
  const deps: Dependencias = { registro, avisar: (linea) => { avisos.push(linea); }, ...extra };
  return { deps, registro, avisos };
}

export const TRAMPAS = {
  contenido: 'contenido-trampa-7f3a',
  adjunto: 'adjunto-trampa-7f3a',
  cuerpo: 'cuerpo-trampa-7f3a',
  usuario: 'usuario-trampa-xyz',
  error: 'error-trampa-7f3a',
} as const;

export async function levantar(deps: Dependencias): Promise<{ puerto: number; servidor: Server; cerrar(): Promise<void> }> {
  const servidor = await escuchar(deps, 0);
  const puerto = (servidor.address() as AddressInfo).port;
  return {
    puerto,
    servidor,
    cerrar: () => new Promise<void>((resolver) => {
      servidor.close(() => { resolver(); });
      servidor.closeAllConnections();
    }),
  };
}

export interface Pedido { metodo?: string; ruta: string; headers?: Record<string, string | string[]>; cuerpo?: Uint8Array }
export interface Recibido { status: number; cuerpo: string; crudos: [string, string][] }

// node:http y no fetch: fetch normaliza paths como //pedidos o ..
export function pedir(puerto: number, { metodo = 'GET', ruta, headers, cuerpo }: Pedido): Promise<Recibido> {
  return new Promise((resolver, rechazar) => {
    // Con cuerpo y sin enmarcado explícito, se pone content-length: node:http no enmarca solo un GET, DELETE u OPTIONS,
    // y el servidor leería el cuerpo como otro pedido en la misma conexión (en macOS corta la conexión del caso siguiente).
    const nombres = Object.keys(headers ?? {}).map((n) => n.toLowerCase());
    const enmarcado = cuerpo === undefined || nombres.includes('content-length') || nombres.includes('transfer-encoding')
      ? headers : { ...headers, 'content-length': String(cuerpo.byteLength) };
    const req = request({ host: '127.0.0.1', port: puerto, method: metodo, path: ruta, headers: enmarcado }, (res) => {
      const trozos: Buffer[] = [];
      res.on('data', (t: Buffer) => { trozos.push(t); });
      res.on('end', () => {
        const crudos: [string, string][] = [];
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) crudos.push([res.rawHeaders[i] ?? '', res.rawHeaders[i + 1] ?? '']);
        resolver({ status: res.statusCode ?? 0, cuerpo: Buffer.concat(trozos).toString('utf8'), crudos });
      });
    });
    req.once('error', rechazar);
    req.end(cuerpo);
  });
}

export const sinDate = (crudos: [string, string][]): [string, string][] => crudos.filter(([n]) => n.toLowerCase() !== 'date');
