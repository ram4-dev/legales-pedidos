import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, Server, ServerResponse } from 'node:http';
import {
  SIGNATURE_HEADER, ACCESS_PATH, FIELDS_PATH, EVENTS_PATH, PEOPLE_PATH, VISIBLE_PATH, QUERY_CAP,
  accessQuery, fieldQuery, visibleQuery, verifySignature, verifySignatureWithBody,
} from '../../contract/src/index.ts';
import { notifyByDefault } from './query.ts';
import type { Dependencies } from './query.ts';
import { readBody } from './body.ts';
import { QUERY_NOTICE, decideAccess, decideFields, decideBatch } from './decision.ts';
import { PEOPLE } from './people.ts';

// Solo rutas internas: el navegador nunca llega acá. Las consultas de un pedido las atiende app y le pregunta a esta API.
export const UNEXPECTED_NOTICE = 'permissions-api: unexpected error';

const BODY_404 = Buffer.from(JSON.stringify({ error: 'not found' }));
const headers = (n: number): Record<string, string> => ({
  'content-type': 'application/json; charset=utf-8',
  'content-length': String(n),
  'cache-control': 'no-store',
});

// La única respuesta de denegación: todas las ramas pasan por acá.
function notFound(res: ServerResponse): void {
  res.writeHead(404, headers(BODY_404.length));
  res.end(BODY_404);
}

async function reply(req: IncomingMessage, res: ServerResponse, deps: Dependencies): Promise<void> {
  try {
    const url = req.url ?? '';
    const path = url.split('?', 1)[0] ?? '';
    if (path === VISIBLE_PATH || path === ACCESS_PATH || path === FIELDS_PATH) {
      const internal = deps.internal;
      // 1. Método, ruta exacta (sin query) e interno configurado. No se lee nada.
      if (req.method !== 'POST' || url !== path || internal === undefined) { notFound(res); return; }
      // 2. Cuerpo con tope. Pasado el tope o con error del stream: el 404.
      const bytes = await readBody(req, QUERY_CAP);
      // 3. Firma v2 sobre método, url crudo, t y los bytes recibidos, ANTES de parsear: nada sin autenticar se parsea.
      if (bytes === undefined || (await verifySignatureWithBody(req.headers[SIGNATURE_HEADER], internal.secret, 'POST', url, bytes)) !== 'valid') {
        notFound(res);
        return;
      }
      // 4. JSON y forma de la consulta. Inválido: aviso fijo y el 404, sin hecho.
      const value = parse(bytes);
      const batch = path === VISIBLE_PATH ? visibleQuery(value) : undefined;
      const single = path === ACCESS_PATH ? accessQuery(value) : undefined;
      const byId = path === FIELDS_PATH ? fieldQuery(value) : undefined;
      if (batch === undefined && single === undefined && byId === undefined) {
        (deps.notify ?? notifyByDefault)(QUERY_NOTICE);
        notFound(res);
        return;
      }
      // 5. Decidir y registrar (decision.ts). Registro fallido -> undefined -> el 404 (el aviso lo da decision.ts).
      const r = batch !== undefined ? await decideBatch(batch, deps)
        : single !== undefined ? await decideAccess(single, deps)
          : byId !== undefined ? await decideFields(byId, deps) : undefined;
      if (r === undefined) { notFound(res); return; }
      // 6. 200 con solo la decisión, armada clave por clave en decision.ts.
      const decisionBody = Buffer.from(JSON.stringify(r));
      res.writeHead(200, headers(decisionBody.length));
      res.end(decisionBody);
      return;
    }
    if (path === PEOPLE_PATH) {
      const internal = deps.internal;
      // El registro de personas y roles, para que app sepa quién es cada X-User y quién tiene cada tarea. GET firmado, sin query.
      if (req.method !== 'GET' || url !== path || internal === undefined || (await verifySignature(req.headers[SIGNATURE_HEADER], internal.secret, 'GET', url)) !== 'valid') {
        notFound(res);
        return;
      }
      const peopleBody = Buffer.from(JSON.stringify({ kind: 'ok', people: PEOPLE }));
      res.writeHead(200, headers(peopleBody.length));
      res.end(peopleBody);
      return;
    }
    if (path === EVENTS_PATH) {
      const internal = deps.internal;
      // url es req.url crudo: la firma cubre la ruta con su query tal como llegó. El || corta antes de verificar.
      if (req.method !== 'GET' || internal === undefined || (await verifySignature(req.headers[SIGNATURE_HEADER], internal.secret, 'GET', url)) !== 'valid') {
        notFound(res);
        return;
      }
      const i = url.indexOf('?');
      const since = i < 0 ? null : new URLSearchParams(url.slice(i + 1)).get('since');   // sin desde: null; repetido: el primero
      const eventBody = Buffer.from(JSON.stringify(await internal.events.readSince(since)));
      res.writeHead(200, headers(eventBody.length));
      res.end(eventBody);
      return;
    }
    notFound(res);
  } catch {
    (deps.notify ?? notifyByDefault)(UNEXPECTED_NOTICE);
    if (!res.headersSent) notFound(res);
  }
}

function parse(bytes: Uint8Array): unknown {
  try { return JSON.parse(Buffer.from(bytes).toString('utf8')) as unknown; } catch { return undefined; }
}

export function createHandler(deps: Dependencies): RequestListener {
  return (req, res) => { void reply(req, res, deps); };
}

export function listen(deps: Dependencies, port: number): Promise<Server> {
  const server = createServer(createHandler(deps));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}
