import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, Server, ServerResponse } from 'node:http';
import {
  CABECERA_FIRMA, RUTA_ACCESO, RUTA_CAMPOS, RUTA_HECHOS, RUTA_PERSONAS, RUTA_VISIBLES, TOPE_CONSULTA,
  consultaAcceso, consultaCampos, consultaVisibles, verificarFirma, verificarFirmaConCuerpo,
} from '../../contrato/src/index.ts';
import { avisarPorDefecto } from './consulta.ts';
import type { Dependencias } from './consulta.ts';
import { leerCuerpo } from './cuerpo.ts';
import { AVISO_CONSULTA, decidirAcceso, decidirCampos, decidirLote } from './decision.ts';
import { PERSONAS } from './personas.ts';

// Solo rutas internas: el navegador nunca llega acá. Las consultas de un pedido las atiende app y le pregunta a esta API.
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
    const url = req.url ?? '';
    const ruta = url.split('?', 1)[0] ?? '';
    if (ruta === RUTA_VISIBLES || ruta === RUTA_ACCESO || ruta === RUTA_CAMPOS) {
      const interno = deps.interno;
      // 1. Método, ruta exacta (sin query) e interno configurado. No se lee nada.
      if (req.method !== 'POST' || url !== ruta || interno === undefined) { noEncontrado(res); return; }
      // 2. Cuerpo con tope. Pasado el tope o con error del stream: el 404.
      const bytes = await leerCuerpo(req, TOPE_CONSULTA);
      // 3. Firma v2 sobre método, url crudo, t y los bytes recibidos, ANTES de parsear: nada sin autenticar se parsea.
      if (bytes === undefined || (await verificarFirmaConCuerpo(req.headers[CABECERA_FIRMA], interno.secreto, 'POST', url, bytes)) !== 'valida') {
        noEncontrado(res);
        return;
      }
      // 4. JSON y forma de la consulta. Inválido: aviso fijo y el 404, sin hecho.
      const valor = parsear(bytes);
      const lote = ruta === RUTA_VISIBLES ? consultaVisibles(valor) : undefined;
      const puntual = ruta === RUTA_ACCESO ? consultaAcceso(valor) : undefined;
      const porId = ruta === RUTA_CAMPOS ? consultaCampos(valor) : undefined;
      if (lote === undefined && puntual === undefined && porId === undefined) {
        (deps.avisar ?? avisarPorDefecto)(AVISO_CONSULTA);
        noEncontrado(res);
        return;
      }
      // 5. Decidir y registrar (decision.ts). Registro fallido -> undefined -> el 404 (el aviso lo da decision.ts).
      const r = lote !== undefined ? await decidirLote(lote, deps)
        : puntual !== undefined ? await decidirAcceso(puntual, deps)
          : porId !== undefined ? await decidirCampos(porId, deps) : undefined;
      if (r === undefined) { noEncontrado(res); return; }
      // 6. 200 con solo la decisión, armada clave por clave en decision.ts.
      const cuerpoDecision = Buffer.from(JSON.stringify(r));
      res.writeHead(200, cabeceras(cuerpoDecision.length));
      res.end(cuerpoDecision);
      return;
    }
    if (ruta === RUTA_PERSONAS) {
      const interno = deps.interno;
      // El registro de personas y roles, para que app sepa quién es cada X-User y quién tiene cada tarea. GET firmado, sin query.
      if (req.method !== 'GET' || url !== ruta || interno === undefined || (await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', url)) !== 'valida') {
        noEncontrado(res);
        return;
      }
      const cuerpoPersonas = Buffer.from(JSON.stringify({ clase: 'ok', personas: PERSONAS }));
      res.writeHead(200, cabeceras(cuerpoPersonas.length));
      res.end(cuerpoPersonas);
      return;
    }
    if (ruta === RUTA_HECHOS) {
      const interno = deps.interno;
      // url es req.url crudo: la firma cubre la ruta con su query tal como llegó. El || corta antes de verificar.
      if (req.method !== 'GET' || interno === undefined || (await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', url)) !== 'valida') {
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
    noEncontrado(res);
  } catch {
    (deps.avisar ?? avisarPorDefecto)(AVISO_INESPERADO);
    if (!res.headersSent) noEncontrado(res);
  }
}

function parsear(bytes: Uint8Array): unknown {
  try { return JSON.parse(Buffer.from(bytes).toString('utf8')) as unknown; } catch { return undefined; }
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
