import { numeroDeCursor } from './hechos.ts';
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from './hechos.ts';
import type { AdjuntoVisible, CampoContenido, DetallePedido, FichaEstado } from './permisos.ts';
import { ESTADOS_PEDIDO, NOMBRES_CAMPO } from './vocabulario.ts';
import type { Faltante } from './vocabulario.ts';
import { linkInterno } from './documentos.ts';
import type { VersionDocumento } from './documentos.ts';

export const CABECERA_SECRETO = 'x-secreto-servicio';   // en minúsculas, como lo da node:http
export const ENTORNO_SECRETO = 'SECRETO_SERVICIOS';     // mismo nombre de variable en los dos servicios
export const TIEMPO_MAXIMO_MS = 2000;                   // por llamada, cuerpo incluido
export const rutaFicha = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/ficha`;
export const rutaDetalle = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/detalle`;
export const RUTA_HECHOS = '/interno/permisos/hechos';
export const rutaHechos = (desde: Cursor | null): string => (desde === null ? RUTA_HECHOS : `${RUTA_HECHOS}?desde=${encodeURIComponent(desde)}`);

// Respuestas 200 de app. Todo status distinto de 200 es una falla (rechazado), nunca «no existe».
export type RespuestaFicha = { readonly clase: 'ok'; readonly ficha: FichaEstado } | { readonly clase: 'no_existe' };
export type RespuestaDetalle = { readonly clase: 'ok'; readonly detalle: DetallePedido } | { readonly clase: 'no_existe' };

export const FALLAS_INTERNAS = ['sin_respuesta', 'tiempo_agotado', 'rechazado', 'fuera_de_contrato'] as const;
export type FallaInterna = (typeof FALLAS_INTERNAS)[number];
export type Llamada = { readonly clase: 'ok'; readonly cuerpo: unknown } | { readonly clase: 'falla'; readonly falla: FallaInterna };
export interface DestinoInterno { readonly url: string; readonly secreto: string; readonly tiempoMs?: number }   // url = origen; una barra final es tolerada (la ruta se resuelve con new URL), un path base no

function objeto(x: unknown): Record<string, unknown> | undefined {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined;
}
const texto = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const entero = (v: unknown, min: number): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? v : undefined);

function lista(v: unknown): readonly unknown[] | undefined {
  return Array.isArray(v) ? (v as readonly unknown[]) : undefined;
}

function textos(v: unknown): readonly string[] | undefined {
  const xs = lista(v);
  if (xs === undefined) return undefined;
  const r: string[] = [];
  for (const x of xs) {
    const t = texto(x);
    if (t === undefined) return undefined;
    r.push(t);
  }
  return r;
}

function faltantes(v: unknown): readonly Faltante[] | undefined {
  const xs = lista(v);
  if (xs === undefined) return undefined;
  const r: Faltante[] = [];
  for (const x of xs) {
    const n = NOMBRES_CAMPO.find((c) => c === x);
    if (n === undefined) return undefined;
    r.push(n);
  }
  return r;
}

function ficha(x: unknown, pedidoId: string): FichaEstado | undefined {
  const f = objeto(x);
  if (f === undefined || f.id !== pedidoId) return undefined;
  const estado = ESTADOS_PEDIDO.find((e) => e === f.estado);
  const responsable = f.responsable === null ? null : texto(f.responsable);
  const falta = faltantes(f.falta);
  const solicitantes = textos(f.solicitantes);
  if (estado === undefined || responsable === undefined || falta === undefined || solicitantes === undefined) return undefined;
  return { id: pedidoId, estado, responsable, falta, solicitantes };
}

export function respuestaFicha(x: unknown, pedidoId: string): RespuestaFicha | undefined {
  const o = objeto(x);
  if (o === undefined) return undefined;
  if (o.clase === 'no_existe') return { clase: 'no_existe' };
  if (o.clase !== 'ok') return undefined;
  const f = ficha(o.ficha, pedidoId);
  return f === undefined ? undefined : { clase: 'ok', ficha: f };
}

const CAMPOS: readonly CampoContenido[] = ['contraparte', 'proposito', 'objeto_servicio', 'plazo'];

function campos(x: unknown): Partial<Record<CampoContenido, string>> | undefined {
  const c = objeto(x);
  if (c === undefined) return undefined;
  const r: Partial<Record<CampoContenido, string>> = {};
  for (const k of CAMPOS) {
    const v = c[k];
    if (v === undefined) continue;
    const t = texto(v);
    if (t === undefined) return undefined;
    r[k] = t;
  }
  return r;
}

function version(x: unknown, pedidoId: string): VersionDocumento | undefined {
  const v = objeto(x);
  if (v === undefined || v.pedidoId !== pedidoId) return undefined;
  const n = entero(v.version, 1);
  const bytes = entero(v.bytes, 0);
  const sha256 = texto(v.sha256);
  const subidoPor = texto(v.subidoPor);
  const en = texto(v.en);
  if (n === undefined || bytes === undefined || sha256 === undefined || subidoPor === undefined || en === undefined) return undefined;
  if (v.link !== linkInterno(pedidoId, n)) return undefined;
  return { pedidoId, version: n, sha256, bytes, subidoPor, en, link: linkInterno(pedidoId, n) };
}

function adjunto(x: unknown): AdjuntoVisible | undefined {
  const a = objeto(x);
  if (a === undefined) return undefined;
  const nombre = texto(a.nombre);
  const tipoMime = texto(a.tipoMime);
  const bytes = entero(a.bytes, 0);
  if (nombre === undefined || tipoMime === undefined || bytes === undefined) return undefined;
  return { nombre, tipoMime, bytes };
}

function mapear<T>(x: unknown, f: (e: unknown) => T | undefined): readonly T[] | undefined {
  const xs = lista(x);
  if (xs === undefined) return undefined;
  const r: T[] = [];
  for (const e of xs) {
    const v = f(e);
    if (v === undefined) return undefined;
    r.push(v);
  }
  return r;
}

function detalle(x: unknown, pedidoId: string): DetallePedido | undefined {
  const d = objeto(x);
  const c = objeto(d?.contenido);
  if (d === undefined || c === undefined) return undefined;
  const cs = campos(c.campos);
  const versiones = mapear(c.versiones, (e) => version(e, pedidoId));
  const adjuntos = mapear(d.adjuntos, adjunto);
  if (cs === undefined || versiones === undefined || adjuntos === undefined) return undefined;
  return { contenido: { campos: cs, versiones }, adjuntos };
}

export function respuestaDetalle(x: unknown, pedidoId: string): RespuestaDetalle | undefined {
  const o = objeto(x);
  if (o === undefined) return undefined;
  if (o.clase === 'no_existe') return { clase: 'no_existe' };
  if (o.clase !== 'ok') return undefined;
  const d = detalle(o.detalle, pedidoId);
  return d === undefined ? undefined : { clase: 'ok', detalle: d };
}

const ACCIONES_PERMISOS = ['acceso_permitido', 'acceso_denegado'] as const;

function hechoPermisos(x: unknown): HechoPermisos | undefined {
  const h = objeto(x);
  if (h === undefined || Object.keys(h).length !== 6) return undefined;
  const id = texto(h.id);
  const en = texto(h.en);
  const pedidoId = texto(h.pedidoId);
  const usuario = h.usuario === null ? null : texto(h.usuario);
  const accion = ACCIONES_PERMISOS.find((a) => a === h.accion);
  if (id === undefined || numeroDeCursor('permisos', id) === undefined || h.origen !== 'permisos') return undefined;
  if (en === undefined || Number.isNaN(Date.parse(en)) || pedidoId === undefined || usuario === undefined || accion === undefined) return undefined;
  return { id, origen: 'permisos', en, pedidoId, usuario, accion };
}

export function lecturaHechosPermisos(x: unknown): LecturaHechos<HechoPermisos> | undefined {
  const o = objeto(x);
  if (o === undefined) return undefined;
  if (o.clase === 'cursor_invalido') return { clase: 'cursor_invalido' };
  if (o.clase !== 'ok') return undefined;
  const cursor = o.cursor === null ? null : texto(o.cursor);
  const hechos = mapear(o.hechos, hechoPermisos);
  if (cursor === undefined || hechos === undefined) return undefined;
  return { clase: 'ok', hechos, cursor };
}

const esTiempo = (e: unknown) => typeof e === 'object' && e !== null && 'name' in e && e.name === 'TimeoutError';

// Nunca rechaza. El resultado de falla lleva solo la FallaInterna: ni el error, ni la URL, ni el secreto.
export async function llamarInterno(d: DestinoInterno, ruta: string): Promise<Llamada> {
  const senal = AbortSignal.timeout(d.tiempoMs ?? TIEMPO_MAXIMO_MS);
  let r: Response;
  try {
    r = await fetch(new URL(ruta, d.url), { method: 'GET', headers: { [CABECERA_SECRETO]: d.secreto }, redirect: 'error', signal: senal });
  } catch (e) {
    return { clase: 'falla', falla: esTiempo(e) ? 'tiempo_agotado' : 'sin_respuesta' };
  }
  if (r.status !== 200) {
    try { await r.body?.cancel(); } catch { /* el cuerpo descartado no importa */ }
    return { clase: 'falla', falla: 'rechazado' };
  }
  let t: string;
  try {
    t = await r.text();
  } catch (e) {
    return { clase: 'falla', falla: esTiempo(e) ? 'tiempo_agotado' : 'sin_respuesta' };
  }
  try {
    return { clase: 'ok', cuerpo: JSON.parse(t) as unknown };
  } catch {
    return { clase: 'falla', falla: 'fuera_de_contrato' };
  }
}

export function fuenteHechosHttp(d: DestinoInterno): FuenteHechos<HechoPermisos> {
  return {
    leerDesde: async (desde) => {
      const l = await llamarInterno(d, rutaHechos(desde));
      if (l.clase === 'falla') throw new Error(`permisos: ${l.falla}`);
      const v = lecturaHechosPermisos(l.cuerpo);
      if (v === undefined) throw new Error('permisos: fuera_de_contrato');
      return v;
    },
  };
}
