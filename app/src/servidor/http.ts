import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { CABECERA_FIRMA, CANALES, USUARIOS, esDeLegales, usuarioPorId, verificarFirma } from '../contrato/index.ts';
import type { DecisorPermisos, FuenteHechos, HechoPermisos, RespuestaDetalle, RespuestaFicha, Usuario } from '../contrato/index.ts';
import { crearCircuito } from './circuito.ts';
import type { AccionLegales, ArchivoSimulado, Circuito, MensajeSimulado, ResultadoAccion } from './circuito.ts';
import { TOPE_VERSION } from './circuito.ts';
import { crearReloj } from './reloj.ts';

export interface OpcionesServidor {
  readonly puerto: number;
  readonly secreto: string;                              // el de /interno/*, compartido con la API de permisos
  readonly permisos: FuenteHechos<HechoPermisos>;        // los hechos de acceso, que lee Auditoría y Métricas
  readonly decisor: DecisorPermisos;                     // decide qué ve cada uno de cada pedido; main.ts usa decisorHttp
  readonly reloj?: () => string;
  readonly bandejaDemo?: string;
  readonly avisar?: (linea: string) => void;
}
export interface Servidor { readonly puerto: number; cerrar(): Promise<void> }

export const AVISO_INESPERADO = 'app: error inesperado';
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
    // Pasado el tope se sigue leyendo sin guardar: cortar la conexión a mitad de la subida le llega al cliente como ECONNRESET.
    if (total <= limite) trozos.push(b);
  }
  if (total > limite) return { ok: false, error: 'muy_grande' };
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

const ACCIONES: readonly string[] = ['escalar', 'marcar_listo', 'completar'];
const ID_PEDIDO = /^P-\d{4,}$/;
const RUTA_ENVIADO = /^\/api\/simulador\/enviados\/(m-\d+)$/;
const RUTA_ADJUNTO = /^\/api\/adjuntos\/(P-\d{4,})\/(\d{1,3})$/;
const RUTA_ENTREGA = /^\/api\/entregas\/(P-\d{4,})$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const requestIdValido = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 100;

function resultadoAccion(res: ServerResponse, r: ResultadoAccion): void {
  if (r.clase === 'no_encontrado') noEncontrado(res);
  else if (r.clase === 'error') {
    const status = r.error === 'contenido_vacio' ? 400 : r.error === 'muy_grande' ? 413 : 409;
    responderJson(res, status, r);
  } else responderJson(res, 200, r);
}

async function cargarDemo(req: IncomingMessage, res: ServerResponse, circuito: Circuito): Promise<void> {
  const l = await leerJson(req);
  if (!l.ok) { responderJson(res, l.error === 'muy_grande' ? 413 : 400, { clase: 'error', error: l.error }); return; }
  if (!esObjeto(l.valor) || (l.valor['archivo'] !== undefined && typeof l.valor['archivo'] !== 'string')) { error400(res, 'json_invalido'); return; }
  const r = await circuito.cargarDemo(l.valor['archivo']);
  if (r.clase === 'no_encontrado') noEncontrado(res);
  else responderJson(res, 200, { procesados: r.procesados, repetidos: r.repetidos, errores: r.errores });
}

async function accionLegales(req: IncomingMessage, res: ServerResponse, u: Usuario, circuito: Circuito): Promise<void> {
  if (!esDeLegales(u)) { noEncontrado(res); return; }
  const l = await leerJson(req);
  if (!l.ok) { responderJson(res, l.error === 'muy_grande' ? 413 : 400, { clase: 'error', error: l.error }); return; }
  const b = l.valor;
  if (!esObjeto(b) || !requestIdValido(b['requestId']) || typeof b['tipo'] !== 'string' || !ACCIONES.includes(b['tipo'])
    || typeof b['pedidoId'] !== 'string' || !ID_PEDIDO.test(b['pedidoId'])) { error400(res, 'json_invalido'); return; }
  resultadoAccion(res, await circuito.accion(u, { requestId: b['requestId'], tipo: b['tipo'] as AccionLegales, pedidoId: b['pedidoId'] }));
}

async function versionLegales(req: IncomingMessage, res: ServerResponse, u: Usuario, circuito: Circuito): Promise<void> {
  if (!esDeLegales(u)) { noEncontrado(res); return; }
  const l = await leerJson(req, LIMITE_VERSIONES);
  if (!l.ok) { responderJson(res, l.error === 'muy_grande' ? 413 : 400, { clase: 'error', error: l.error }); return; }
  const b = l.valor;
  if (!esObjeto(b) || !requestIdValido(b['requestId']) || typeof b['pedidoId'] !== 'string' || !ID_PEDIDO.test(b['pedidoId'])
    || typeof b['contenidoBase64'] !== 'string' || !BASE64.test(b['contenidoBase64'])) { error400(res, 'json_invalido'); return; }
  resultadoAccion(res, await circuito.subirVersion(u, {
    requestId: b['requestId'], pedidoId: b['pedidoId'], contenido: Buffer.from(b['contenidoBase64'], 'base64'),
  }));
}

const error400 = (res: ServerResponse, error: string): void => { responderJson(res, 400, { clase: 'error', error }); };

// `adjuntos`: hasta 5 archivos { nombre, tipoMime?, base64 }, que juntos no pasan de 1 MB decodificados.
function leerAdjuntos(v: unknown): readonly ArchivoSimulado[] | 'json_invalido' | 'contenido_vacio' | 'muy_grande' {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 5) return 'json_invalido';
  const lista: ArchivoSimulado[] = [];
  let total = 0;
  for (const a of v as unknown[]) {
    if (!esObjeto(a)) return 'json_invalido';
    const { nombre, tipoMime, base64 } = a;
    if (typeof nombre !== 'string' || nombre.length > 200 || typeof base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
      || (tipoMime !== undefined && (typeof tipoMime !== 'string' || tipoMime.length > 100))) return 'json_invalido';
    const contenido = Uint8Array.from(Buffer.from(base64, 'base64'));
    if (contenido.length === 0) return 'contenido_vacio';
    total += contenido.length;
    if (total > TOPE_VERSION) return 'muy_grande';
    lista.push({ nombre, tipoMime: typeof tipoMime === 'string' ? tipoMime : '', contenido });
  }
  return lista;
}

// Descarga con un nombre que viaja seguro en la cabecera: ASCII de respaldo y el nombre real en UTF-8.
function descargar(res: ServerResponse, nombre: string, contenido: Uint8Array): void {
  const ascii = nombre.replace(/[^\x20-\x7e]|["\\]/g, '_');
  res.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
    'content-length': String(contenido.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  });
  res.end(contenido);
}

async function enviarMensaje(req: IncomingMessage, res: ServerResponse, u: Usuario, circuito: Circuito): Promise<void> {
  if (u.rol === 'admin') { noEncontrado(res); return; }
  // Con adjuntos el cuerpo puede llegar a 1,5 MiB; el texto del mensaje sigue topado en 16 KiB.
  const l = await leerJson(req, LIMITE_VERSIONES);
  if (!l.ok) {
    if (l.error === 'muy_grande') responderJson(res, 413, { clase: 'error', error: 'muy_grande' });
    else error400(res, 'json_invalido');
    return;
  }
  const b = l.valor;
  if (typeof b !== 'object' || b === null || Array.isArray(b)) { error400(res, 'json_invalido'); return; }
  const { canal, asunto, cuerpo, respondeA, adjuntos } = b as Record<string, unknown>;
  if (typeof canal !== 'string' || !(CANALES as readonly string[]).includes(canal)) { error400(res, 'canal_invalido'); return; }
  if (typeof cuerpo !== 'string' || (asunto !== undefined && (typeof asunto !== 'string' || asunto.length > 200))
    || (respondeA !== undefined && typeof respondeA !== 'string')) { error400(res, 'json_invalido'); return; }
  if (Buffer.byteLength(cuerpo) + Buffer.byteLength(typeof asunto === 'string' ? asunto : '') > LIMITE_JSON) {
    responderJson(res, 413, { clase: 'error', error: 'muy_grande' });
    return;
  }
  const archivos = leerAdjuntos(adjuntos);
  if (archivos === 'json_invalido' || archivos === 'contenido_vacio') { error400(res, archivos); return; }
  if (archivos === 'muy_grande') { responderJson(res, 413, { clase: 'error', error: 'muy_grande' }); return; }
  const m: MensajeSimulado = {
    canal: canal as MensajeSimulado['canal'], cuerpo,
    ...(asunto === undefined ? {} : { asunto: asunto as string }),
    ...(respondeA === undefined ? {} : { respondeA: respondeA as string }),
    ...(archivos.length === 0 ? {} : { archivos }),
  };
  const r = await circuito.recibir(u, m);
  if (r.clase === 'no_encontrado') noEncontrado(res);
  else if (r.clase === 'error') error400(res, r.error);
  else responderJson(res, 200, { pedidoId: r.pedidoId, mensaje: r.mensaje });
}

const RUTA_INTERNA = /^\/interno\/pedidos\/([^/]+)\/(ficha|detalle)$/;
const idDecodificado = (crudo: string): string | undefined => { try { return decodeURIComponent(crudo); } catch { return undefined; } };

// Solo para la API de permisos. La firma cubre req.url crudo, query incluida; cualquier falla es el 404 único.
async function interno(req: IncomingMessage, res: ServerResponse, ruta: string, circuito: Circuito, secreto: string): Promise<void> {
  if (req.method !== 'GET' || (await verificarFirma(req.headers[CABECERA_FIRMA], secreto, 'GET', req.url ?? '')) !== 'valida') { noEncontrado(res); return; }
  const m = RUTA_INTERNA.exec(ruta);
  const id = m === null ? undefined : idDecodificado(m[1] ?? '');
  if (m === null || id === undefined) { noEncontrado(res); return; }
  if (m[2] === 'ficha') {
    const ficha = await circuito.ficha(id);
    responderJson(res, 200, (ficha === undefined ? { clase: 'no_existe' } : { clase: 'ok', ficha }) satisfies RespuestaFicha);
  } else {
    const detalle = await circuito.detalle(id);
    responderJson(res, 200, (detalle === undefined ? { clase: 'no_existe' } : { clase: 'ok', detalle }) satisfies RespuestaDetalle);
  }
}

async function responder(
  req: IncomingMessage, res: ServerResponse, circuito: Circuito, secreto: string, avisar: (linea: string) => void,
): Promise<void> {
  try {
    const ruta = (req.url ?? '').split('?', 1)[0] ?? '';
    const consulta = new URLSearchParams((req.url ?? '').split('?').slice(1).join('?'));
    if (ruta.startsWith('/interno/')) { await interno(req, res, ruta, circuito, secreto); return; }
    if (req.method === 'GET' && ruta === '/api/usuarios') {
      responderJson(res, 200, USUARIOS.map(publico));
      return;
    }
    if (ruta.startsWith('/api/')) {
      const u = identidad(req);
      if (u === undefined) { noEncontrado(res); return; }
      if (req.method === 'POST' && ruta === '/api/simulador/mensajes') { await enviarMensaje(req, res, u, circuito); return; }
      if (req.method === 'GET' && ruta === '/api/simulador/enviados') { responderJson(res, 200, await circuito.enviados(u)); return; }
      if (req.method === 'GET' && ruta === '/api/simulador/demo') { responderJson(res, 200, await circuito.archivosDemo()); return; }
      if (req.method === 'POST' && ruta === '/api/simulador/demo') { await cargarDemo(req, res, circuito); return; }
      if (req.method === 'GET' && ruta === '/api/notificaciones') { responderJson(res, 200, await circuito.notificaciones(u)); return; }
      if (req.method === 'GET' && ruta === '/api/auditoria') {
        const a = await circuito.auditoria(u, consulta.get('pedidoId') ?? undefined);
        if (a === undefined) noEncontrado(res); else responderJson(res, 200, a);
        return;
      }
      if (req.method === 'GET' && ruta === '/api/metricas') {
        const m = await circuito.metricas(u);
        if (m === undefined) noEncontrado(res); else responderJson(res, 200, m);
        return;
      }
      if (req.method === 'GET' && ruta === '/api/legales/tablero') {
        const t = await circuito.tablero(u);
        if (t === undefined) noEncontrado(res); else responderJson(res, 200, t);
        return;
      }
      if (req.method === 'POST' && ruta === '/api/legales/acciones') { await accionLegales(req, res, u, circuito); return; }
      if (req.method === 'POST' && ruta === '/api/legales/versiones') { await versionLegales(req, res, u, circuito); return; }
      const entrega = RUTA_ENTREGA.exec(ruta)?.[1];
      if (req.method === 'GET' && entrega !== undefined) {
        const e = await circuito.entrega(u, entrega);
        if (e === undefined) { noEncontrado(res); return; }
        res.writeHead(200, {
          'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${e.nombre}"`,
          'content-length': String(e.contenido.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        });
        res.end(e.contenido);
        return;
      }
      const enviado = RUTA_ENVIADO.exec(ruta)?.[1];
      if (req.method === 'GET' && enviado !== undefined) {
        const t = await circuito.textoEnviado(u, enviado);
        if (t === undefined) { noEncontrado(res); return; }
        const cuerpo = Buffer.from(t);
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': String(cuerpo.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(cuerpo);
        return;
      }
      const adj = RUTA_ADJUNTO.exec(ruta);
      if (req.method === 'GET' && adj !== null) {
        const a = await circuito.adjunto(u, adj[1] ?? '', Number(adj[2]));
        if (a === undefined) { noEncontrado(res); return; }
        descargar(res, a.nombre, a.contenido);
        return;
      }
      if (req.method === 'GET' && ruta === '/api/mis-pedidos') { responderJson(res, 200, await circuito.misPedidos(u)); return; }
    }
    noEncontrado(res);
  } catch {
    avisar(AVISO_INESPERADO);
    if (!res.headersSent) json(res, 500, CUERPO_500);
  }
}

const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };

export function iniciar(o: OpcionesServidor): Promise<Servidor> {
  const avisar = o.avisar ?? avisarPorDefecto;
  const circuito = crearCircuito({
    reloj: o.reloj ?? crearReloj(),
    bandejaDemo: o.bandejaDemo ?? fileURLToPath(new URL('../../src/intake/fixtures/bandeja-demo', import.meta.url)),
    permisos: o.permisos,
    decisor: o.decisor,
  });
  const server = createServer((req, res) => { void responder(req, res, circuito, o.secreto, avisar); });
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
