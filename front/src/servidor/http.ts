import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { servirEstatico } from './estaticos.ts';
import { reenviar } from './proxy.ts';

export interface OpcionesServidor {
  readonly puerto: number;
  readonly app: string;          // origen del servicio app (/api/*)
  readonly permisos: string;     // origen de la API de permisos (/pedidos/*)
  readonly tiempoProxyMs?: number;
  readonly avisar?: (linea: string) => void;
}
export interface Servidor { readonly puerto: number; cerrar(): Promise<void> }

export const AVISO_INESPERADO = 'front: error inesperado';

function json(res: ServerResponse, status: number, cuerpo: Buffer): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(cuerpo.length), 'cache-control': 'no-store' });
  res.end(cuerpo);
}
const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));
const CUERPO_500 = Buffer.from(JSON.stringify({ error: 'error interno' }));

// El front no conoce rutas: /api/* va a app, /pedidos/* a la API de permisos, y sirve la interfaz compilada.
async function responder(req: IncomingMessage, res: ServerResponse, o: OpcionesServidor, avisar: (linea: string) => void): Promise<void> {
  try {
    const ruta = (req.url ?? '').split('?', 1)[0] ?? '';
    if (ruta.startsWith('/api/')) { reenviar(req, res, { servicio: 'app', origen: o.app }, avisar, o.tiempoProxyMs); return; }
    if (ruta.startsWith('/pedidos/')) { reenviar(req, res, { servicio: 'permisos', origen: o.permisos }, avisar, o.tiempoProxyMs); return; }
    if (req.method === 'GET' && (await servirEstatico(ruta, res))) return;
    json(res, 404, CUERPO_404);
  } catch {
    avisar(AVISO_INESPERADO);
    if (!res.headersSent) json(res, 500, CUERPO_500);
  }
}

const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };

export function iniciar(o: OpcionesServidor): Promise<Servidor> {
  const avisar = o.avisar ?? avisarPorDefecto;
  const server = createServer((req, res) => { void responder(req, res, o, avisar); });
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
