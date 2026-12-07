import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, Server, ServerResponse } from 'node:http';
import { CABECERA_SECRETO, RUTA_HECHOS } from '../../app/src/contrato/index.ts';
import { avisarPorDefecto, consultarEstado, consultarPedido } from './consulta.ts';
import type { Dependencias } from './consulta.ts';

// Mismo formato de ID que valida el Intake (app/src/intake/hechos.ts). El contrato no lo exporta.
export const RUTA_ESTADO = /^\/pedidos\/(P-\d{4,})\/estado$/;
export const RUTA_PEDIDO = /^\/pedidos\/(P-\d{4,})$/;
export const AVISO_INESPERADO = 'api-permisos: error inesperado';

const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));
const cabeceras = (n: number): Record<string, string> => ({
  'content-type': 'application/json; charset=utf-8',
  'content-length': String(n),
  'cache-control': 'no-store',
});

// La única respuesta de denegación: todas las ramas pasan por acá.
function noEncontrado(res: ServerResponse): void {
  res.writeHead(404, cabeceras(CUERPO_404.length));
  res.end(CUERPO_404);
}

// Compara los SHA-256: largo fijo de 32 bytes, así timingSafeEqual no lanza y el largo del secreto no cambia el camino.
export function secretoValido(recibido: string | string[] | undefined, esperado: string): boolean {
  if (typeof recibido !== 'string') return false;
  const h = (s: string): Buffer => createHash('sha256').update(s, 'utf8').digest();
  return timingSafeEqual(h(recibido), h(esperado));
}

async function responder(req: IncomingMessage, res: ServerResponse, deps: Dependencias): Promise<void> {
  try {
    const url = req.url ?? '';
    const ruta = url.split('?', 1)[0] ?? '';
    if (ruta === RUTA_HECHOS) {
      const interno = deps.interno;
      if (req.method !== 'GET' || interno === undefined || !secretoValido(req.headers[CABECERA_SECRETO], interno.secreto)) {
        noEncontrado(res);
        return;
      }
      const i = url.indexOf('?');
      const desde = i < 0 ? null : new URLSearchParams(url.slice(i + 1)).get('desde');   // sin desde: null; repetido: el primero
      const cuerpoHechos = Buffer.from(JSON.stringify(await interno.hechos.leerDesde(desde)));
      res.writeHead(200, cabeceras(cuerpoHechos.length));
      res.end(cuerpoHechos);
      return;
    }
    const idEstado = RUTA_ESTADO.exec(ruta)?.[1];
    const idPedido = RUTA_PEDIDO.exec(ruta)?.[1];
    if (req.method !== 'GET' || (idEstado === undefined && idPedido === undefined)) {
      noEncontrado(res);
      return;
    }
    const x = req.headers['x-user'];
    const usuario = typeof x === 'string' ? x : undefined;
    const r = idEstado !== undefined ? await consultarEstado(idEstado, usuario, deps) : await consultarPedido(idPedido ?? '', usuario, deps);
    if (r.clase === 'no_encontrado') {
      noEncontrado(res);
      return;
    }
    const cuerpo = Buffer.from(JSON.stringify(r.cuerpo));
    res.writeHead(200, cabeceras(cuerpo.length));
    res.end(cuerpo);
  } catch {
    (deps.avisar ?? avisarPorDefecto)(AVISO_INESPERADO);
    if (!res.headersSent) noEncontrado(res);
  }
}

export function crearManejador(deps: Dependencias): RequestListener {
  return (req, res) => { void responder(req, res, deps); };
}

export function escuchar(deps: Dependencias, puerto: number): Promise<Server> {
  const server = createServer(crearManejador(deps));
  return new Promise((resolver, rechazar) => {
    server.once('error', rechazar);
    server.listen(puerto, '127.0.0.1', () => {
      server.off('error', rechazar);
      resolver(server);
    });
  });
}
