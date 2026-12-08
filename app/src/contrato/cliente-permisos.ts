import { CABECERA_FIRMA, RUTA_ACCESO, RUTA_CAMPOS, RUTA_PERSONAS, RUTA_VISIBLES, firmarConCuerpo, firmarPedido, lecturaHechosPermisos, respuestaAcceso, respuestaCampos, respuestaPersonas, respuestaVisibles, rutaHechos } from '../../../contrato/src/index.ts';
import type { Acceso, CampoVisible, DecisionVisible, FichaEstado, FuenteHechos, HechoPermisos, ResultadoAcceso, Usuario, UsuarioId } from '../../../contrato/src/index.ts';

// El cliente de app hacia la API de permisos: llamadas firmadas, y lo que hace app cuando permisos falla (negar).
export const TIEMPO_MAXIMO_MS = 2000;                   // por llamada, cuerpo incluido
export const AVISO_DECISOR = 'app: permisos no decidió, se niega';  // una línea por consulta negada por falla
export const FALLAS_INTERNAS = ['sin_respuesta', 'tiempo_agotado', 'rechazado', 'fuera_de_contrato'] as const;
export type FallaInterna = (typeof FALLAS_INTERNAS)[number];
export type Llamada = { readonly clase: 'ok'; readonly cuerpo: unknown } | { readonly clase: 'falla'; readonly falla: FallaInterna };
export interface DestinoInterno { readonly url: string; readonly secreto: string; readonly tiempoMs?: number }   // url = origen; una barra final es tolerada (la ruta se resuelve con new URL), un path base no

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

// El puerto que usa app. Nunca rechaza: falla o fuera de contrato = negar.
export interface DecisorPermisos {
  visibles(usuario: UsuarioId | null, fichas: readonly FichaEstado[]): Promise<readonly DecisionVisible[]>;   // falla -> []
  acceso(a: Acceso, usuario: UsuarioId | null, ficha: FichaEstado): Promise<ResultadoAcceso>;                // falla -> 'denegado'
  campos(usuario: UsuarioId | null, pedidoId: string, ficha: FichaEstado | undefined): Promise<readonly CampoVisible[]>;   // falla -> []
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
    campos: async (usuario, pedidoId, ficha) => {
      const l = await llamarInterno(d, RUTA_CAMPOS, { usuario, pedidoId, ficha: ficha === undefined ? null : copia(ficha) });
      const v = l.clase === 'ok' ? respuestaCampos(l.cuerpo) : undefined;
      if (v === undefined) { avisar(AVISO_DECISOR); return []; }
      return v.campos;
    },
  };
}

// El registro de personas de la API de permisos. Rechaza si permisos falla o responde fuera de contrato.
export async function leerPersonas(d: DestinoInterno): Promise<readonly Usuario[]> {
  const l = await llamarInterno(d, RUTA_PERSONAS);
  if (l.clase === 'falla') throw new Error(`permisos: ${l.falla}`);
  const v = respuestaPersonas(l.cuerpo);
  if (v === undefined) throw new Error('permisos: fuera_de_contrato');
  return v.personas;
}
