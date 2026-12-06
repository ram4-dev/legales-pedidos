import { setTimeout as dormir } from 'node:timers/promises';
import type { Credenciales } from './credenciales.ts';
import type { ClienteWatch } from './gmail-avisos.ts';
import { HistorialVencido } from './gmail.ts';
import type { ClienteGmail, MensajeRaw, PaginaHistorial } from './gmail.ts';

export const INTENTOS = 5;
export const TIEMPO_MAXIMO_MS = 30_000;
export type CodigoErrorGmail =
  | 'red' | 'cuota_o_servidor' | 'cuota_diaria'          // transitorios
  | 'no_autorizado' | 'refresh_invalido' | 'permiso' | 'http';

// El mensaje es solo código y estado: nunca lleva cuerpo, URL, tokens ni credenciales (05 §6).
export class ErrorGmail extends Error {
  override name = 'ErrorGmail';
  codigo: CodigoErrorGmail;
  estado: number | null;
  transitorio: boolean;

  constructor(codigo: CodigoErrorGmail, estado: number | null) {
    super(`Gmail: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`)
      + (codigo === 'refresh_invalido' ? ': volvé a correr npm run autorizar-gmail' : ''));
    this.codigo = codigo;
    this.estado = estado;
    this.transitorio = codigo === 'red' || codigo === 'cuota_o_servidor' || codigo === 'cuota_diaria';
  }
}

export interface DependenciasHttp {
  fetch?: typeof fetch;                                        // por defecto globalThis.fetch
  esperar?: (ms: number, señal?: AbortSignal) => Promise<void>; // por defecto setTimeout de node:timers/promises con { signal }
  azar?: () => number;                                         // por defecto Math.random
  señal?: AbortSignal;
  intentos?: number;                                           // por defecto INTENTOS
  tiempoMaximo?: number;                                       // ms por pedido; por defecto TIEMPO_MAXIMO_MS
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const ESTADOS_REINTENTABLES = new Set([429, 500, 502, 503, 504]);
const RAZONES_DE_TASA = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

interface Respuesta { estado: number; cuerpo: unknown }   // cuerpo: JSON parseado, o undefined si no lo era

const objeto = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : {};
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const textos = (x: unknown): string[] => lista(x).filter((v): v is string => typeof v === 'string');
const ok = (estado: number) => estado >= 200 && estado < 300;

// Los reasons de un error de Gmail (`error.errors[].reason`). Solo se usan para decidir; nunca se copian.
const razones = (cuerpo: unknown): string[] =>
  lista(objeto(objeto(cuerpo)['error'])['errors']).map((e) => objeto(e)['reason']).filter((r): r is string => typeof r === 'string');

export function crearClienteGmail(cred: Credenciales, deps: DependenciasHttp = {}): ClienteGmail & ClienteWatch {
  const hacerFetch = deps.fetch ?? globalThis.fetch;
  const esperar = deps.esperar ?? ((ms: number, señal?: AbortSignal) => dormir(ms, undefined, { signal: señal }));
  const azar = deps.azar ?? Math.random;
  const señal = deps.señal;
  const intentos = deps.intentos ?? INTENTOS;
  const tiempoMaximo = deps.tiempoMaximo ?? TIEMPO_MAXIMO_MS;
  let acceso: string | null = null;   // access token: solo en este closure

  function siCortado(): void {
    if (señal?.aborted === true) throw señal.reason;
  }

  // Un pedido. null = falló la red o venció el tiempo; un corte por la señal se relanza.
  async function unPedido(url: string, init: RequestInit): Promise<Respuesta | null> {
    siCortado();
    const tiempo = AbortSignal.timeout(tiempoMaximo);
    let estado: number;
    let texto: string;
    try {
      const r = await hacerFetch(url, { ...init, signal: señal === undefined ? tiempo : AbortSignal.any([señal, tiempo]) });
      estado = r.status;
      texto = await r.text();
    } catch {
      siCortado();
      return null;
    }
    let cuerpo: unknown;
    try {
      cuerpo = JSON.parse(texto);
    } catch {
      cuerpo = undefined;
    }
    return { estado, cuerpo };
  }

  // Reintenta red y estados transitorios con backoff exponencial y jitter. El contador se comparte
  // entre las vueltas de un mismo pedido (un 401 no consume intento).
  async function conReintentos(
    hacer: () => Promise<Respuesta | null>, porTasa: boolean, usados = { n: 0 },
  ): Promise<Respuesta> {
    for (;;) {
      const r = await hacer();
      const reintentar = r === null || ESTADOS_REINTENTABLES.has(r.estado)
        || (porTasa && r.estado === 403 && razones(r.cuerpo).some((x) => RAZONES_DE_TASA.has(x)));
      if (!reintentar) return r;
      usados.n += 1;
      if (usados.n >= intentos) throw r === null ? new ErrorGmail('red', null) : new ErrorGmail('cuota_o_servidor', r.estado);
      await esperar(2 ** (usados.n - 1) * 1000 + Math.floor(azar() * 1000), señal);
      siCortado();
    }
  }

  async function canjear(): Promise<string> {
    const cuerpo = new URLSearchParams({
      client_id: cred.clientId, client_secret: cred.clientSecret, refresh_token: cred.refreshToken, grant_type: 'refresh_token',
    });
    const r = await conReintentos(() => unPedido(URL_TOKEN, { method: 'POST', body: cuerpo }), false);
    const datos = objeto(r.cuerpo);
    if (ok(r.estado)) {
      const token = datos['access_token'];
      if (typeof token === 'string' && token !== '') return token;
      throw new ErrorGmail('no_autorizado', r.estado);
    }
    if ((r.estado === 400 || r.estado === 401) && datos['error'] === 'invalid_grant') throw new ErrorGmail('refresh_invalido', r.estado);
    throw new ErrorGmail('no_autorizado', r.estado);
  }

  // Pedido autenticado a Gmail (GET, o POST con cuerpo JSON). Devuelve las respuestas 2xx y 404 (cada método decide qué significa el 404).
  async function pedir(metodo: 'GET' | 'POST', ruta: string, params: URLSearchParams, cuerpo?: unknown): Promise<Respuesta> {
    const consulta = params.toString();
    const url = `${API}${ruta}${consulta === '' ? '' : `?${consulta}`}`;
    const usados = { n: 0 };
    let refrescado = false;
    for (;;) {
      acceso ??= await canjear();
      const token = acceso;
      const init: RequestInit = metodo === 'POST'
        ? { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }
        : { method: 'GET', headers: { authorization: `Bearer ${token}` } };
      const r = await conReintentos(() => unPedido(url, init), true, usados);
      if (ok(r.estado) || r.estado === 404) return r;
      if (r.estado === 401) {
        if (refrescado) throw new ErrorGmail('no_autorizado', 401);
        refrescado = true;
        acceso = null;
        continue;
      }
      if (r.estado === 403) throw new ErrorGmail(razones(r.cuerpo).includes('dailyLimitExceeded') ? 'cuota_diaria' : 'permiso', 403);
      throw new ErrorGmail('http', r.estado);
    }
  }

  // Un 2xx que no es JSON o al que le falta el campo usado es un error de protocolo.
  function campoTexto(r: Respuesta, campo: string): string {
    const v = objeto(r.cuerpo)[campo];
    if (r.cuerpo === undefined || typeof v !== 'string') throw new ErrorGmail('http', r.estado);
    return v;
  }

  return {
    async cuenta(): Promise<string> {
      const r = await pedir('GET', '/profile', new URLSearchParams());
      if (r.estado === 404) throw new ErrorGmail('http', 404);
      const email = campoTexto(r, 'emailAddress');
      if (email === '') throw new ErrorGmail('http', r.estado);
      return email;
    },

    async watch(topic: string): Promise<{ expiracion: number }> {
      const r = await pedir('POST', '/watch', new URLSearchParams(), { topicName: topic, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' });
      if (r.estado === 404) throw new ErrorGmail('http', 404);
      // Solo se usa `expiration` (epoch ms, como texto de dígitos o entero); el historyId de la respuesta se descarta.
      const e = objeto(r.cuerpo)['expiration'];
      const expiracion = typeof e === 'string' && /^\d{1,16}$/.test(e) ? Number(e) : e;
      if (typeof expiracion !== 'number' || !Number.isSafeInteger(expiracion) || expiracion <= 0) throw new ErrorGmail('http', r.estado);
      return { expiracion };
    },

    async historyIdActual(): Promise<string> {
      const r = await pedir('GET', '/profile', new URLSearchParams());
      if (r.estado === 404) throw new ErrorGmail('http', 404);
      return campoTexto(r, 'historyId');
    },

    async historial(desde: string, pagina?: string): Promise<PaginaHistorial> {
      const params = new URLSearchParams({ startHistoryId: desde, labelId: 'INBOX' });
      params.append('historyTypes', 'messageAdded');
      params.append('historyTypes', 'labelAdded');
      params.append('maxResults', '500');
      if (pagina !== undefined) params.append('pageToken', pagina);
      const r = await pedir('GET', '/history', params);
      if (r.estado === 404) throw new HistorialVencido();
      const historyId = campoTexto(r, 'historyId');
      const datos = objeto(r.cuerpo);
      const idDe = (x: unknown) => objeto(objeto(x)['message'])['id'];
      const ids = lista(datos['history']).flatMap((h) => {
        const registro = objeto(h);
        const agregados = lista(registro['messagesAdded']).map(idDe);
        const conInbox = lista(registro['labelsAdded']).filter((x) => textos(objeto(x)['labelIds']).includes('INBOX')).map(idDe);
        return [...agregados, ...conInbox].filter((id): id is string => typeof id === 'string');
      });
      const siguiente = datos['nextPageToken'];
      return { ids, historyId, ...(typeof siguiente === 'string' ? { siguiente } : {}) };
    },

    async recientes(cota: number): Promise<{ ids: string[]; hayMas: boolean }> {
      const r = await pedir('GET', '/messages', new URLSearchParams({ labelIds: 'INBOX', maxResults: String(cota) }));
      if (r.estado === 404) throw new ErrorGmail('http', 404);
      if (r.cuerpo === undefined) throw new ErrorGmail('http', r.estado);
      const datos = objeto(r.cuerpo);
      const ids = lista(datos['messages']).map((m) => objeto(m)['id']).filter((id): id is string => typeof id === 'string');
      return { ids, hayMas: datos['nextPageToken'] !== undefined };
    },

    async mensajeRaw(id: string): Promise<MensajeRaw | null> {
      const r = await pedir('GET', `/messages/${encodeURIComponent(id)}`, new URLSearchParams({ format: 'raw' }));
      if (r.estado === 404) return null;
      // Solo id, labelIds y raw: el snippet y el resto de la respuesta se descartan acá.
      return { id: campoTexto(r, 'id'), labelIds: textos(objeto(r.cuerpo)['labelIds']), raw: campoTexto(r, 'raw') };
    },
  };
}
