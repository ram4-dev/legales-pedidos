import { numeroDeCursor } from './hechos.ts';
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from './hechos.ts';
import { ACCESOS, CAMPOS_VISIBLES, RESULTADOS_ACCESO, ROLES_SOBRE_PEDIDO } from './permisos.ts';
import type { Acceso, AdjuntoVisible, CampoContenido, CampoVisible, DecisionVisible, DetallePedido, FichaEstado, ResultadoAcceso } from './permisos.ts';
import type { UsuarioId } from './usuarios.ts';
import { ESTADOS_PEDIDO, NOMBRES_CAMPO } from './vocabulario.ts';
import type { Faltante } from './vocabulario.ts';
import { linkInterno } from './documentos.ts';
import type { VersionDocumento } from './documentos.ts';

export const CABECERA_FIRMA = 'x-firma-servicio';       // en minúsculas, como lo da node:http
export const VENTANA_FIRMA_S = 60;                       // segundos aceptados hacia atrás y hacia adelante
export const ENTORNO_SECRETO = 'SECRETO_SERVICIOS';     // mismo nombre de variable en los dos servicios
export const TIEMPO_MAXIMO_MS = 2000;                   // por llamada, cuerpo incluido
export const rutaFicha = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/ficha`;
export const rutaDetalle = (id: string): string => `/interno/pedidos/${encodeURIComponent(id)}/detalle`;
export const RUTA_HECHOS = '/interno/permisos/hechos';
export const rutaHechos = (desde: Cursor | null): string => (desde === null ? RUTA_HECHOS : `${RUTA_HECHOS}?desde=${encodeURIComponent(desde)}`);
export const RUTA_VISIBLES = '/interno/permisos/visibles';
export const RUTA_ACCESO = '/interno/permisos/acceso';
export const TOPE_CONSULTA = 1024 * 1024;                          // bytes del cuerpo de una consulta; más, el 404
export const AVISO_DECISOR = 'app: permisos no decidió, se niega';  // una línea por consulta negada por falla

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
// Mismo formato de ID que exigen el Intake y las rutas públicas de permisos.
const ID_PEDIDO = /^P-\d{4,}$/;
const idDePedido = (v: unknown): string | undefined => { const t = texto(v); return t !== undefined && ID_PEDIDO.test(t) ? t : undefined; };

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

const ACCIONES_ACCESO = ['acceso_permitido', 'acceso_denegado'] as const;

function hechoPermisos(x: unknown): HechoPermisos | undefined {
  const h = objeto(x);
  if (h === undefined || Object.keys(h).length !== 6) return undefined;
  const id = texto(h.id);
  const en = texto(h.en);
  const usuario = h.usuario === null ? null : texto(h.usuario);
  if (id === undefined || numeroDeCursor('permisos', id) === undefined || h.origen !== 'permisos') return undefined;
  if (en === undefined || Number.isNaN(Date.parse(en)) || usuario === undefined) return undefined;
  if (h.accion === 'listado') {
    const cantidad = entero(h.cantidad, 0);
    return cantidad === undefined ? undefined : { id, origen: 'permisos', en, usuario, accion: 'listado', cantidad };
  }
  const pedidoId = idDePedido(h.pedidoId);
  const accion = ACCIONES_ACCESO.find((a) => a === h.accion);
  if (pedidoId === undefined || accion === undefined) return undefined;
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

// Nunca rechaza. El resultado de falla lleva solo la FallaInterna: ni el error, ni la URL, ni el secreto, ni la firma.
export async function llamarInterno(d: DestinoInterno, ruta: string, cuerpo?: unknown): Promise<Llamada> {
  const senal = AbortSignal.timeout(d.tiempoMs ?? TIEMPO_MAXIMO_MS);
  let u: URL;
  try {
    u = new URL(ruta, d.url);
  } catch {
    return { clase: 'falla', falla: 'sin_respuesta' };
  }
  let firma: string;
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    // Se firma lo que viaja (href sin origen ni fragmento), no la ruta pedida: new URL normaliza .. y un ? final sobrevive en href pero no en search
    const viaja = new URL(u);
    viaja.hash = '';
    const enLinea = viaja.href.slice(viaja.origin.length);
    if (cuerpo === undefined) {
      firma = await firmarPedido(d.secreto, 'GET', enLinea);
    } else {
      bytes = new TextEncoder().encode(JSON.stringify(cuerpo));   // una sola vez: lo firmado es lo que viaja
      firma = await firmarConCuerpo(d.secreto, 'POST', enLinea, bytes);
    }
  } catch {
    return { clase: 'falla', falla: 'rechazado' };
  }
  let r: Response;
  try {
    r = bytes === undefined
      ? await fetch(u, { method: 'GET', headers: { [CABECERA_FIRMA]: firma }, redirect: 'error', signal: senal })
      : await fetch(u, { method: 'POST', headers: { [CABECERA_FIRMA]: firma, 'content-type': 'application/json' }, body: bytes, redirect: 'error', signal: senal });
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

export type VerificacionFirma = 'valida' | 'invalida';

const FORMATO_FIRMA = /^t=([1-9]\d{0,11}),f=([0-9a-f]{64})$/;
const textoFirmado = (metodo: string, ruta: string, t: number, hashCuerpo?: string): string =>
  hashCuerpo === undefined ? `v1\n${metodo}\n${ruta}\n${t}` : `v2\n${metodo}\n${ruta}\n${t}\n${hashCuerpo}`;
// new Uint8Array(cuerpo) copia a un Uint8Array<ArrayBuffer>, que es lo que pide subtle.digest en los tipos de TS 7.
const hashDe = async (cuerpo: Uint8Array): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new Uint8Array(cuerpo)));
const segundosAhora = (): number => Math.floor(Date.now() / 1000);
const claveHmac = (secreto: string, uso: 'sign' | 'verify'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, [uso]);
const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
function bytesDeHex(h: string): Uint8Array<ArrayBuffer> {
  const r = new Uint8Array(new ArrayBuffer(h.length / 2));
  for (let i = 0; i < r.length; i++) r[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return r;
}

// Con secreto vacío, importKey rechaza y la promesa también.
export async function firmarPedido(secreto: string, metodo: string, ruta: string, t: number = segundosAhora()): Promise<string> {
  const f = hex(await crypto.subtle.sign('HMAC', await claveHmac(secreto, 'sign'), new TextEncoder().encode(textoFirmado(metodo, ruta, t))));
  return `t=${t},f=${f}`;
}

// Nunca rechaza. La firma se verifica con subtle.verify (tiempo constante), sin calcular la esperada como texto.
export async function verificarFirma(valor: unknown, secreto: string, metodo: string, ruta: string, ahora: number = segundosAhora()): Promise<VerificacionFirma> {
  if (typeof valor !== 'string') return 'invalida';
  const m = FORMATO_FIRMA.exec(valor);
  if (m === null) return 'invalida';
  const t = Number(m[1]);
  if (Math.abs(ahora - t) > VENTANA_FIRMA_S) return 'invalida';
  try {
    return (await crypto.subtle.verify('HMAC', await claveHmac(secreto, 'verify'), bytesDeHex(m[2] ?? ''), new TextEncoder().encode(textoFirmado(metodo, ruta, t)))) ? 'valida' : 'invalida';
  } catch {
    return 'invalida';
  }
}

// Con secreto vacío, importKey rechaza y la promesa también.
export async function firmarConCuerpo(secreto: string, metodo: string, ruta: string, cuerpo: Uint8Array, t: number = segundosAhora()): Promise<string> {
  const texto = textoFirmado(metodo, ruta, t, await hashDe(cuerpo));
  const f = hex(await crypto.subtle.sign('HMAC', await claveHmac(secreto, 'sign'), new TextEncoder().encode(texto)));
  return `t=${t},f=${f}`;
}

// Nunca rechaza. Formato, ventana y subtle.verify igual que verificarFirma, sobre el texto v2 con el hash de los bytes recibidos.
export async function verificarFirmaConCuerpo(valor: unknown, secreto: string, metodo: string, ruta: string, cuerpo: Uint8Array, ahora: number = segundosAhora()): Promise<VerificacionFirma> {
  if (typeof valor !== 'string') return 'invalida';
  const m = FORMATO_FIRMA.exec(valor);
  if (m === null) return 'invalida';
  const t = Number(m[1]);
  if (Math.abs(ahora - t) > VENTANA_FIRMA_S) return 'invalida';
  try {
    const texto = new TextEncoder().encode(textoFirmado(metodo, ruta, t, await hashDe(cuerpo)));
    return (await crypto.subtle.verify('HMAC', await claveHmac(secreto, 'verify'), bytesDeHex(m[2] ?? ''), texto)) ? 'valida' : 'invalida';
  } catch {
    return 'invalida';
  }
}

// Ida: las arma app, las valida permisos.
export interface ConsultaVisibles { readonly usuario: UsuarioId | null; readonly fichas: readonly FichaEstado[] }
export interface ConsultaAcceso { readonly acceso: Acceso; readonly usuario: UsuarioId | null; readonly ficha: FichaEstado }

function fichaPropia(x: unknown): FichaEstado | undefined {
  const id = idDePedido(objeto(x)?.id);
  return id === undefined ? undefined : ficha(x, id);
}

export function consultaVisibles(x: unknown): ConsultaVisibles | undefined {
  const o = objeto(x);
  if (o === undefined) return undefined;
  const usuario = o.usuario === null ? null : texto(o.usuario);
  const fichas = mapear(o.fichas, fichaPropia);
  if (usuario === undefined || fichas === undefined) return undefined;
  if (new Set(fichas.map((f) => f.id)).size !== fichas.length) return undefined;
  return { usuario, fichas };
}

export function consultaAcceso(x: unknown): ConsultaAcceso | undefined {
  const o = objeto(x);
  if (o === undefined) return undefined;
  const acceso = ACCESOS.find((a) => a === o.acceso);
  const usuario = o.usuario === null ? null : texto(o.usuario);
  const f = fichaPropia(o.ficha);
  if (acceso === undefined || usuario === undefined || f === undefined) return undefined;
  return { acceso, usuario, ficha: f };
}

// Vuelta: las arma permisos, las valida app.
export type RespuestaVisibles = { readonly clase: 'ok'; readonly visibles: readonly DecisionVisible[] };
export type RespuestaAcceso = { readonly clase: 'permitido' } | { readonly clase: 'denegado' };

export function respuestaVisibles(x: unknown, pedidas: readonly FichaEstado[]): RespuestaVisibles | undefined {
  const o = objeto(x);
  if (o === undefined || o.clase !== 'ok' || Object.keys(o).length !== 2) return undefined;
  const xs = lista(o.visibles);
  if (xs === undefined) return undefined;
  const pedidos = new Set(pedidas.map((f) => f.id));
  const vistos = new Set<string>();
  const visibles: DecisionVisible[] = [];
  for (const x1 of xs) {
    const e = objeto(x1);
    if (e === undefined || Object.keys(e).length !== 3) return undefined;
    const id = texto(e.id);
    const rol = ROLES_SOBRE_PEDIDO.find((r) => r === e.rol);
    const cs = mapear(e.campos, (c) => CAMPOS_VISIBLES.find((k) => k === c));
    if (id === undefined || !pedidos.has(id) || vistos.has(id) || rol === undefined || rol === 'otro_empleado' || cs === undefined) return undefined;   // decidirVisibles nunca da otro_empleado
    if (cs.length === 0 || new Set<CampoVisible>(cs).size !== cs.length) return undefined;
    vistos.add(id);
    visibles.push({ id, rol, campos: cs });
  }
  return { clase: 'ok', visibles };
}

export function respuestaAcceso(x: unknown): RespuestaAcceso | undefined {
  const o = objeto(x);
  if (o === undefined || Object.keys(o).length !== 1) return undefined;
  const clase = RESULTADOS_ACCESO.find((r) => r === o.clase);
  return clase === undefined ? undefined : { clase };
}

// El puerto que usa app. Nunca rechaza: falla o fuera de contrato = negar.
export interface DecisorPermisos {
  visibles(usuario: UsuarioId | null, fichas: readonly FichaEstado[]): Promise<readonly DecisionVisible[]>;   // falla -> []
  acceso(a: Acceso, usuario: UsuarioId | null, ficha: FichaEstado): Promise<ResultadoAcceso>;                // falla -> 'denegado'
}

export function decisorHttp(d: DestinoInterno, avisar: (linea: string) => void = () => undefined): DecisorPermisos {
  // La ficha viaja clave por clave: nada que no sea de FichaEstado sale de app.
  const copia = (f: FichaEstado): FichaEstado => ({ id: f.id, estado: f.estado, responsable: f.responsable, falta: [...f.falta], solicitantes: [...f.solicitantes] });
  return {
    visibles: async (usuario, fichas) => {
      const l = await llamarInterno(d, RUTA_VISIBLES, { usuario, fichas: fichas.map(copia) });
      const v = l.clase === 'ok' ? respuestaVisibles(l.cuerpo, fichas) : undefined;
      if (v === undefined) { avisar(AVISO_DECISOR); return []; }
      return v.visibles;
    },
    acceso: async (acceso, usuario, ficha) => {
      const l = await llamarInterno(d, RUTA_ACCESO, { acceso, usuario, ficha: copia(ficha) });
      const v = l.clase === 'ok' ? respuestaAcceso(l.cuerpo) : undefined;
      if (v === undefined) { avisar(AVISO_DECISOR); return 'denegado'; }
      return v.clase;
    },
  };
}
