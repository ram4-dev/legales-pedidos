import type { Credenciales } from './credenciales.ts';
import type { ConfigAvisos, MensajePubSub, Suscriptor } from './gmail-avisos.ts';

export const TIEMPO_MAXIMO_MS = 45_000;                 // por pedido (mayor que TOPE_PULL_MS)
export type CodigoErrorPubSub =
  | 'red' | 'cuota_o_servidor'                          // transitorios
  | 'no_autorizado' | 'credencial_invalida' | 'scope_faltante' | 'permiso' | 'no_existe' | 'http';

// El mensaje es solo código y estado: nunca lleva cuerpo, URL, tokens, secretos ni nombres de recursos (05 §6).
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;

  constructor(codigo: CodigoErrorPubSub, estado: number | null) {
    super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`)
      + (codigo === 'scope_faltante' ? ': volvé a correr npm run autorizar-gmail con --con-avisos' : ''));
    this.codigo = codigo;
    this.estado = estado;
    this.transitorio = codigo === 'red' || codigo === 'cuota_o_servidor';
  }
}

export interface DependenciasPubSub {
  fetch?: typeof fetch;            // por defecto globalThis.fetch
  ahora?: () => number;            // epoch ms; por defecto Date.now (vencimiento del token)
  señal?: AbortSignal;             // señal del proceso
  tiempoMaximo?: number;           // ms por pedido; por defecto TIEMPO_MAXIMO_MS
}

const API = 'https://pubsub.googleapis.com/v1';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/pubsub';
const ESTADOS_TRANSITORIOS = new Set([429, 500, 502, 503, 504]);

const ok = (estado: number) => estado >= 200 && estado < 300;
const objeto = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : {};

export function crearSuscriptor(config: ConfigAvisos, cred: Credenciales, deps: DependenciasPubSub = {}): Suscriptor {
  const hacerFetch = deps.fetch ?? globalThis.fetch;
  const ahora = deps.ahora ?? Date.now;
  const señalProceso = deps.señal;
  const tiempoMaximo = deps.tiempoMaximo ?? TIEMPO_MAXIMO_MS;
  const base = `${API}/projects/${encodeURIComponent(config.proyecto)}/subscriptions/${encodeURIComponent(config.suscripcion)}`;
  let acceso: string | null = null;   // access token: solo en este closure
  let venceEn = 0;

  // Un pedido: la señal de la llamada o la del proceso se relanzan tal cual; cualquier otro fallo es de red.
  async function pedido(url: string, init: RequestInit, señalLlamada?: AbortSignal): Promise<Response> {
    const señales = [señalProceso, señalLlamada, AbortSignal.timeout(tiempoMaximo)].filter((s): s is AbortSignal => s !== undefined);
    try {
      return await hacerFetch(url, { ...init, signal: AbortSignal.any(señales) });
    } catch {
      throw fallaDeRed(señalLlamada);
    }
  }

  function fallaDeRed(señalLlamada?: AbortSignal): unknown {
    if (señalLlamada?.aborted === true) return señalLlamada.reason;
    if (señalProceso?.aborted === true) return señalProceso.reason;
    return new ErrorPubSub('red', null);
  }

  // Un corte o el vencimiento del tiempo mientras se lee el cuerpo falla igual que el fetch; un cuerpo que no es JSON es 'http'.
  async function leerJson(r: Response, señalLlamada?: AbortSignal): Promise<unknown> {
    let texto: string;
    try {
      texto = await r.text();
    } catch {
      throw fallaDeRed(señalLlamada);
    }
    try {
      return JSON.parse(texto);
    } catch {
      return undefined;
    }
  }

  // El cuerpo de una respuesta de error no se lee: se suelta.
  function soltar(r: Response): void {
    r.body?.cancel().catch(() => {});
  }

  async function pedirToken(señalLlamada?: AbortSignal): Promise<string> {
    const cuerpo = new URLSearchParams({
      client_id: cred.clientId, client_secret: cred.clientSecret, refresh_token: cred.refreshToken,
      grant_type: 'refresh_token', scope: SCOPE,
    });
    const r = await pedido(URL_TOKEN, { method: 'POST', body: cuerpo }, señalLlamada);
    if (!ok(r.status)) {
      if (ESTADOS_TRANSITORIOS.has(r.status)) {
        soltar(r);
        throw new ErrorPubSub('cuota_o_servidor', r.status);
      }
      if (r.status === 400 || r.status === 401) {
        // Del cuerpo solo se mira el campo `error`; nada de él se copia.
        const motivo = objeto(await leerJson(r, señalLlamada))['error'];
        throw new ErrorPubSub(motivo === 'invalid_scope' || motivo === 'invalid_grant' ? 'scope_faltante' : 'credencial_invalida', r.status);
      }
      soltar(r);
      throw new ErrorPubSub('no_autorizado', r.status);
    }
    const datos = objeto(await leerJson(r, señalLlamada));
    const token = datos['access_token'];
    if (typeof token !== 'string' || token === '') throw new ErrorPubSub('no_autorizado', r.status);
    const otorgado = datos['scope'];
    if (typeof otorgado === 'string' && !otorgado.split(' ').includes(SCOPE)) throw new ErrorPubSub('scope_faltante', null);
    venceEn = ahora() + (Number(datos['expires_in']) || 3600) * 1000 - 60_000;
    return token;
  }

  async function llamar(sufijo: ':pull' | ':acknowledge', cuerpo: unknown, señalLlamada?: AbortSignal): Promise<unknown> {
    let refrescado = false;
    for (;;) {
      if (acceso === null || ahora() >= venceEn) acceso = await pedirToken(señalLlamada);
      const r = await pedido(`${base}${sufijo}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${acceso}`, 'content-type': 'application/json' },
        body: JSON.stringify(cuerpo),
      }, señalLlamada);
      if (ok(r.status)) {
        const datos = await leerJson(r, señalLlamada);
        if (datos === undefined) throw new ErrorPubSub('http', r.status);
        return datos;
      }
      soltar(r);
      if (r.status === 401) {
        if (refrescado) throw new ErrorPubSub('no_autorizado', 401);
        refrescado = true;
        acceso = null;
        continue;
      }
      if (ESTADOS_TRANSITORIOS.has(r.status)) throw new ErrorPubSub('cuota_o_servidor', r.status);
      if (r.status === 403) throw new ErrorPubSub('permiso', 403);
      if (r.status === 404) throw new ErrorPubSub('no_existe', 404);
      throw new ErrorPubSub('http', r.status);
    }
  }

  return {
    async pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]> {
      const recibidos = objeto(await llamar(':pull', { maxMessages: max }, señal))['receivedMessages'];
      if (!Array.isArray(recibidos)) return [];
      // Solo ackId y data: messageId, publishTime y atributos se descartan acá.
      return recibidos.flatMap((m): MensajePubSub[] => {
        const ackId = objeto(m)['ackId'];
        if (typeof ackId !== 'string' || ackId === '') return [];
        const data = objeto(objeto(m)['message'])['data'];
        return [{ ackId, data: typeof data === 'string' ? data : '' }];
      });
    },

    async ack(ids: readonly string[]): Promise<void> {
      if (ids.length === 0) return;
      await llamar(':acknowledge', { ackIds: [...ids] });
    },
  };
}
