import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, Server, ServerResponse } from 'node:http';
import { avisarPorDefecto, consultarEstado } from './consulta.ts';
import type { Dependencias } from './consulta.ts';

// Mismo formato de ID que valida el Intake (intake/src/hechos.ts). El contrato no lo exporta.
export const RUTA_ESTADO = /^\/pedidos\/(P-\d{4,})\/estado$/;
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

async function responder(req: IncomingMessage, res: ServerResponse, deps: Dependencias): Promise<void> {
  try {
    const ruta = (req.url ?? '').split('?', 1)[0] ?? '';
    const id = RUTA_ESTADO.exec(ruta)?.[1];
    if (req.method !== 'GET' || id === undefined) {
      noEncontrado(res);
      return;
    }
    const x = req.headers['x-user'];
    const r = await consultarEstado(id, typeof x === 'string' ? x : undefined, deps);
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
