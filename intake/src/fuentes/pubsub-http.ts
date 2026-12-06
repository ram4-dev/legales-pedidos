import { createSign } from 'node:crypto';
import type { CuentaDeServicio } from './credenciales.ts';
import type { ConfigAvisos, MensajePubSub, Suscriptor } from './gmail-avisos.ts';

export const TIEMPO_MAXIMO_MS = 45_000;                 // por pedido (mayor que TOPE_PULL_MS)
export type CodigoErrorPubSub =
  | 'red' | 'cuota_o_servidor'                          // transitorios
  | 'no_autorizado' | 'credencial_invalida' | 'permiso' | 'no_existe' | 'http';

// El mensaje es solo código y estado: nunca lleva cuerpo, URL, tokens, clave ni nombres de recursos (05 §6).
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;

  constructor(codigo: CodigoErrorPubSub, estado: number | null) {
    super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`));
    this.codigo = codigo;
    this.estado = estado;
    this.transitorio = codigo === 'red' || codigo === 'cuota_o_servidor';
  }
}

export interface DependenciasPubSub {
  fetch?: typeof fetch;            // por defecto globalThis.fetch
  ahora?: () => number;            // epoch ms; por defecto Date.now (iat/exp del JWT y vencimiento del token)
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
const b64url = (s: string) => Buffer.from(s).toString('base64url');

export function crearSuscriptor(config: ConfigAvisos, cuenta: CuentaDeServicio, deps: DependenciasPubSub = {}): Suscriptor {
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
      if (señalLlamada?.aborted === true) throw señalLlamada.reason;
      if (señalProceso?.aborted === true) throw señalProceso.reason;
      throw new ErrorPubSub('red', null);
    }
  }

  // El cuerpo de una respuesta de error no se lee: se suelta.
  function soltar(r: Response): void {
    r.body?.cancel().catch(() => {});
  }

  async function pedirToken(señalLlamada?: AbortSignal): Promise<string> {
    const iat = Math.floor(ahora() / 1000);
    const cabecera = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(JSON.stringify({ iss: cuenta.email, scope: SCOPE, aud: URL_TOKEN, iat, exp: iat + 3600 }));
    const firma = createSign('RSA-SHA256').update(`${cabecera}.${claims}`).sign(cuenta.clave).toString('base64url');
    const cuerpo = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabecera}.${claims}.${firma}`,
    });
    const r = await pedido(URL_TOKEN, { method: 'POST', body: cuerpo }, señalLlamada);
    if (!ok(r.status)) {
      soltar(r);
      if (ESTADOS_TRANSITORIOS.has(r.status)) throw new ErrorPubSub('cuota_o_servidor', r.status);
      if (r.status === 400 || r.status === 401) throw new ErrorPubSub('credencial_invalida', r.status);
      throw new ErrorPubSub('no_autorizado', r.status);
    }
    let datos: Record<string, unknown>;
    try {
      datos = objeto(await r.json());
    } catch {
      datos = {};
    }
    const token = datos['access_token'];
    if (typeof token !== 'string' || token === '') throw new ErrorPubSub('no_autorizado', r.status);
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
        try {
          return await r.json();
        } catch {
          throw new ErrorPubSub('http', r.status);
        }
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
