import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { USUARIOS, esDeLegales, usuarioPorId } from '../../../app/src/contrato/index.ts';
import type { Usuario } from '../../../app/src/contrato/index.ts';
import { servirEstatico } from './estaticos.ts';

export interface OpcionesServidor {
  readonly puerto: number;
  readonly reloj?: () => string;
  readonly bandejaDemo?: string;
  readonly avisar?: (linea: string) => void;
}
export interface Servidor { readonly puerto: number; cerrar(): Promise<void> }

export const AVISO_INESPERADO = 'front: error inesperado';
export const LIMITE_JSON = 16 * 1024;
export const LIMITE_VERSIONES = 1_500_000;

const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));
const CUERPO_500 = Buffer.from(JSON.stringify({ error: 'error interno' }));

function json(res: ServerResponse, status: number, cuerpo: Buffer): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(cuerpo.length),
    'cache-control': 'no-store',
  });
  res.end(cuerpo);
}
export const responderJson = (res: ServerResponse, status: number, valor: unknown): void => { json(res, status, Buffer.from(JSON.stringify(valor))); };

// La única respuesta de denegación: todas las ramas pasan por acá.
export const noEncontrado = (res: ServerResponse): void => { json(res, 404, CUERPO_404); };

// Cuerpo JSON con tope: más del límite -> 'muy_grande' sin parsear; inválido -> 'json_invalido'.
export async function leerJson(req: IncomingMessage, limite: number = LIMITE_JSON): Promise<{ ok: true; valor: unknown } | { ok: false; error: 'muy_grande' | 'json_invalido' }> {
  const trozos: Buffer[] = [];
  let total = 0;
  for await (const t of req) {
    const b = t as Buffer;
    total += b.length;
    if (total > limite) return { ok: false, error: 'muy_grande' };
    trozos.push(b);
  }
  try {
    return { ok: true, valor: JSON.parse(Buffer.concat(trozos).toString('utf8')) as unknown };
  } catch {
    return { ok: false, error: 'json_invalido' };
  }
}

// `X-User` es el id exacto; repetido, en mayúsculas o desconocido no resuelve.
export function identidad(req: IncomingMessage): Usuario | undefined {
  const x = req.headers['x-user'];
  return typeof x === 'string' ? usuarioPorId(x) : undefined;
}

const publico = (u: Usuario): Record<string, string> =>
  esDeLegales(u) ? { id: u.id, nombre: u.nombre, rol: u.rol, tarea: u.tarea } : { id: u.id, nombre: u.nombre, rol: u.rol };

async function responder(req: IncomingMessage, res: ServerResponse, avisar: (linea: string) => void): Promise<void> {
  try {
    const ruta = (req.url ?? '').split('?', 1)[0] ?? '';
    if (req.method === 'GET' && ruta === '/api/usuarios') {
      responderJson(res, 200, USUARIOS.map(publico));
      return;
    }
    if (ruta.startsWith('/api/')) {
      // El resto de /api/* llega con T5 a T8; hasta entonces toda ruta pide identidad y no existe.
      noEncontrado(res);
      return;
    }
    if (req.method === 'GET' && (await servirEstatico(ruta, res))) return;
    noEncontrado(res);
  } catch {
    avisar(AVISO_INESPERADO);
    if (!res.headersSent) json(res, 500, CUERPO_500);
  }
}

const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };

export function iniciar(o: OpcionesServidor): Promise<Servidor> {
  const avisar = o.avisar ?? avisarPorDefecto;
  const server = createServer((req, res) => { void responder(req, res, avisar); });
  return new Promise((resolver, rechazar) => {
    server.once('error', rechazar);
    server.listen(o.puerto, '127.0.0.1', () => {
      server.off('error', rechazar);
      resolver({
        puerto: (server.address() as AddressInfo).port,
        cerrar: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
      });
    });
  });
}
