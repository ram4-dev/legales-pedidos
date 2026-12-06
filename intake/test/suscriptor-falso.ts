import type { Credenciales } from '../src/fuentes/credenciales.ts';
import type { MensajePubSub, Suscriptor } from '../src/fuentes/gmail-avisos.ts';

export const CONFIG_PRUEBA = { proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba' };
export const TOPIC_PRUEBA = 'projects/proyecto-de-prueba/topics/topic-de-prueba';
// Las credenciales de Gmail de #14: alimentan también al cliente de Pub/Sub.
export const CRED_PRUEBA: Credenciales = {
  clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', refreshToken: 'refresh-de-prueba-no-real',
};

// emailAddress por defecto 'legales@empresa.test'; `crudo` es el `data` tal cual (para avisos ilegibles).
export type AvisoPrueba = { historyId: string | number; emailAddress?: string } | { crudo: string };

// Suscripción en memoria con la semántica de Pub/Sub que usa el ciclo (05 §9.1): lo entregado queda «en vuelo»
// hasta el ack, y lo que no se confirma se puede reentregar.
export class SuscriptorFalso implements Suscriptor {
  antesDePull: ((n: number) => void) | null = null;   // n = número de llamada a pull (desde 1)
  maximos: number[] = [];                             // el `max` de cada pull
  acks: string[][] = [];                              // ids de cada ack exitoso
  fallas: { pull: Error[]; ack: Error[] } = { pull: [], ack: [] };   // la próxima llamada saca el primero y lo lanza
  #bitacora: string[];
  #cola: MensajePubSub[] = [];
  #enVuelo = new Map<string, string>();               // ackId -> data
  #siguiente = 0;
  #pulls = 0;

  constructor(bitacora: string[] = []) {
    this.#bitacora = bitacora;
  }

  publicar(a: AvisoPrueba): string {
    const data = 'crudo' in a
      ? a.crudo
      : Buffer.from(JSON.stringify({ emailAddress: a.emailAddress ?? 'legales@empresa.test', historyId: a.historyId })).toString('base64');
    const ackId = this.#nuevoAckId();
    this.#cola.push({ ackId, data });
    return ackId;
  }

  // Lo que está en vuelo sin confirmar vuelve al principio de la cola, con ackId nuevo.
  reentregar(): void {
    const vuelta = [...this.#enVuelo.values()].map((data) => ({ ackId: this.#nuevoAckId(), data }));
    this.#enVuelo.clear();
    this.#cola.unshift(...vuelta);
  }

  get pendientes(): number {
    return this.#cola.length + this.#enVuelo.size;
  }

  async pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]> {
    señal.throwIfAborted();
    this.#pulls += 1;
    if (this.#pulls > 2000) throw new Error('bucle sin fin');
    this.#bitacora.push('pull');
    this.maximos.push(max);
    this.antesDePull?.(this.#pulls);
    señal.throwIfAborted();
    const falla = this.fallas.pull.shift();
    if (falla !== undefined) throw falla;
    const entregados = this.#cola.splice(0, max);
    for (const m of entregados) this.#enVuelo.set(m.ackId, m.data);
    return entregados;
  }

  async ack(ackIds: readonly string[]): Promise<void> {
    const falla = this.fallas.ack.shift();
    if (falla !== undefined) throw falla;
    this.#bitacora.push(`ack ${ackIds.join(',')}`);
    this.acks.push([...ackIds]);
    for (const id of ackIds) this.#enVuelo.delete(id);
  }

  #nuevoAckId(): string {
    this.#siguiente += 1;
    return `ack-de-prueba-${this.#siguiente}`;
  }
}

export interface RelojFalso {
  ahora(): number;
  esperar(ms: number, señal?: AbortSignal): Promise<void>;
  esperas: number[];
  alEsperar: ((n: number) => void) | null;   // n = cantidad de esperas hasta ahora
  avanzar(ms: number): void;
}

// Reloj a mano: el tiempo solo avanza con `esperar` y `avanzar`, y ningún test duerme.
export function relojFalso(inicio = Date.UTC(2026, 11, 6, 10, 0, 0)): RelojFalso {
  let t = inicio;
  const reloj: RelojFalso = {
    ahora: () => t,
    esperas: [],
    alEsperar: null,
    avanzar: (ms) => { t += ms; },
    esperar: async (ms, señal) => {
      señal?.throwIfAborted();
      reloj.esperas.push(ms);
      t += ms;
      if (reloj.esperas.length > 2000) throw new Error('bucle sin fin');
      reloj.alEsperar?.(reloj.esperas.length);
      señal?.throwIfAborted();
    },
  };
  return reloj;
}

export interface PedidoPubSub { url: string; metodo: string; cuerpo: unknown; autorizacion: string | null }
type Falla = Response | Error;

const API = 'https://pubsub.googleapis.com/v1/projects/proyecto-de-prueba/subscriptions/suscripcion-de-prueba';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } });

// Traduce el suscriptor falso a la API REST de Pub/Sub y al endpoint de token, para probar el cliente real sin red.
// Mientras queden elementos en `fallas.<token|pull|ack>`, el pedido correspondiente devuelve el primero (un Error se
// lanza, una Response se devuelve) sin llegar al suscriptor. El test puede agregar elementos más tarde.
export function fetchDePubSub(
  s: SuscriptorFalso, o: { fallas?: { token?: Falla[]; pull?: Falla[]; ack?: Falla[] } } = {},
): typeof fetch & { pedidos: PedidoPubSub[] } {
  const fallas = o.fallas ?? {};
  fallas.token ??= [];
  fallas.pull ??= [];
  fallas.ack ??= [];
  const pedidos: PedidoPubSub[] = [];
  const falla = (lista: Falla[]): Response | null => {
    const f = lista.shift();
    if (f === undefined) return null;
    if (f instanceof Error) throw f;
    return f;
  };
  const falso = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    const metodo = init?.method ?? 'GET';
    const texto = init?.body === undefined || init.body === null ? null : String(init.body);
    const autorizacion = new Headers(init?.headers).get('authorization');
    if (metodo === 'POST' && url === URL_TOKEN) {
      pedidos.push({ url, metodo, cuerpo: new URLSearchParams(texto ?? ''), autorizacion });
      return falla(fallas.token as Falla[])
        ?? json({ access_token: 'acceso-pubsub-de-prueba-no-real', expires_in: 3599, scope: 'https://www.googleapis.com/auth/pubsub', token_type: 'Bearer' });
    }
    if (metodo === 'POST' && (url === `${API}:pull` || url === `${API}:acknowledge`)) {
      const cuerpo: Record<string, unknown> = texto === null ? {} : JSON.parse(texto);
      pedidos.push({ url, metodo, cuerpo, autorizacion });
      if (url === `${API}:pull`) {
        const f = falla(fallas.pull as Falla[]);
        if (f !== null) return f;
        const mensajes = await s.pull(Number(cuerpo['maxMessages']), init?.signal ?? new AbortController().signal);
        if (mensajes.length === 0) return json({});
        return json({
          receivedMessages: mensajes.map((m) => ({
            ackId: m.ackId,
            message: { data: m.data, messageId: 'id-mensaje-de-prueba', publishTime: '2026-12-06T10:00:00Z' },
          })),
        });
      }
      const f = falla(fallas.ack as Falla[]);
      if (f !== null) return f;
      await s.ack(cuerpo['ackIds'] as string[]);
      return json({});
    }
    throw new Error('URL no prevista');
  };
  return Object.assign(falso as typeof fetch, { pedidos });
}
