import { unexpectedError } from '../errors.ts';

export const PULL_MAX = 100;
export const RENEWAL_MS = 24 * 60 * 60 * 1000;
export const EMPTY_PAUSE_MS = 1_000;
export const FAILURE_PAUSE_MS = 10_000;
export const PULL_CAP_MS = 30_000;

export interface Notice { emailAddress: string; historyId: string }                 // historyId: solo dígitos

// Lo que lanza un Suscriptor. El mensaje es solo código y estado: nunca lleva cuerpo, URL, tokens, secretos ni nombres de recursos.
export type PubSubErrorCode = 'network' | 'quota_or_server' | 'not_authorized' | 'permission' | 'not_exists' | 'http';
export class PubSubError extends Error {
  override name = 'PubSubError';
  code: PubSubErrorCode;
  status: number | null;
  transient: boolean;

  constructor(code: PubSubErrorCode, status: number | null) {
    super(`Pub/Sub: ${code}` + (status === null ? '' : ` (HTTP ${status})`));
    this.code = code;
    this.status = status;
    this.transient = code === 'network' || code === 'quota_or_server';
  }
}

export interface PubSubMessage { ackId: string; data: string }                     // data: base64 (estándar o URL) de {"emailAddress","historyId"}
export interface Subscriber {
  pull(max: number, signal: AbortSignal): Promise<PubSubMessage[]>;                 // [] = nada; lanza PubSubError; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
export interface WatchClient {
  account(): Promise<string>;                                                       // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiration: number }>;                           // users.watch; expiración en epoch ms
}
export interface Continuous {
  topic: string;                                                                   // opaco: se pasa tal cual a watch.watch
  intervalMs: number;                                                             // respaldo y reintento de watch
  subscriber: Subscriber; watch: WatchClient;
  sync(): Promise<boolean>;                                                 // true = tanda guardada; false = falla transitoria ya informada (o corte); lanza = fatal
  now(): number; wait(ms: number, signal: AbortSignal): Promise<void>;
  output(text: string): void; error(text: string): void; signal: AbortSignal;
}

// Un aviso es un dato no confiable: parseo defensivo, null = ilegible.
export function decodeNotice(data: string): Notice | null {
  if (data === '') return null;
  let j: unknown;
  try {
    j = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));   // 'base64' de Node acepta el alfabeto estándar y el de URL
  } catch {
    return null;
  }
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return null;
  const { emailAddress, historyId } = j as Record<string, unknown>;
  const h = typeof historyId === 'number' && Number.isSafeInteger(historyId) && historyId >= 0 ? String(historyId) : historyId;
  if (typeof emailAddress !== 'string' || emailAddress === '' || typeof h !== 'string' || !/^\d{1,20}$/.test(h)) return null;
  return { emailAddress, historyId: h };
}

export function pullCap(restMs: number): number {
  return Math.min(Math.max(restMs, 1_000), PULL_CAP_MS);
}

// El ciclo del modo continuo (05 §4.2): renovar el watch, sincronizar, pedir avisos y confirmarlos solo después de
// guardar. Es un solo ciclo secuencial: no hay dos sincronizaciones a la vez ni hace falta ningún candado.
// Vuelve solo al abortar la señal; lanza ante un error fatal.
export async function runContinuous(c: Continuous): Promise<void> {
  const seconds = Math.round(c.intervalMs / 1000);
  const transient = (e: unknown) => (e as { transient?: unknown } | null)?.transient === true;
  const timedOut = (e: unknown) => e instanceof DOMException && e.name === 'TimeoutError';
  // Solo los errores propios (GmailError, PubSubError: tienen `transitorio: boolean`) tienen mensaje cerrado; de los demás solo name y code.
  const text = (e: unknown) => typeof (e as { transient?: unknown } | null)?.transient === 'boolean' ? (e as Error).message : unexpectedError(e);
  const pause = async (ms: number) => {
    try {
      await c.wait(ms, c.signal);
    } catch (e) {
      if (!c.signal.aborted) throw e;
    }
  };
  let ownAccount: string | null = null;
  let nextRenewal = 0;
  let nextBackup = 0;

  async function renew(onStart: boolean): Promise<void> {
    try {
      ownAccount ??= (await c.watch.account()).toLowerCase();
      const { expiration } = await c.watch.watch(c.topic);
      c.output(`watch: vigente hasta ${new Date(expiration).toISOString()}`);
      nextRenewal = c.now() + RENEWAL_MS;
    } catch (e) {
      if (c.signal.aborted) return;
      if (onStart && !transient(e)) throw e;                         // error de configuración
      c.error(`${text(e)}; se reintenta en ${seconds} s`);
      nextRenewal = c.now() + c.intervalMs;
    }
  }

  // El plazo del respaldo se reinicia tras cualquier intento (éxito o falla transitoria).
  async function sync(): Promise<boolean> {
    const ok = await c.sync();
    nextBackup = c.now() + c.intervalMs;
    return ok;
  }

  async function confirm(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      await c.subscriber.ack(ids);
    } catch (e) {
      if (c.signal.aborted) return;
      if (!transient(e)) throw e;
      c.error(`${text(e)}; los avisos se reentregarán`);
    }
  }

  await renew(true);
  if (c.signal.aborted) return;
  await sync();                                                            // sincronización inicial, sin avisos en la mano
  for (;;) {
    if (c.signal.aborted) return;
    if (c.now() >= nextRenewal) {
      await renew(false);
      if (c.signal.aborted) return;
    }
    let messages: PubSubMessage[];
    try {
      const pullSignal = AbortSignal.any([c.signal, AbortSignal.timeout(pullCap(nextBackup - c.now()))]);
      messages = await c.subscriber.pull(PULL_MAX, pullSignal);
    } catch (e) {
      if (c.signal.aborted) return;
      if (timedOut(e)) {
        messages = [];                                                     // el tope del cliente venció: pull vacío
      } else if (transient(e)) {
        c.error(`${text(e)}; se reintenta en ${FAILURE_PAUSE_MS / 1000} s`);
        await pause(FAILURE_PAUSE_MS);
        if (c.signal.aborted) return;
        if (c.now() >= nextBackup) await sync();                    // con Pub/Sub caído el respaldo corre igual; sin avisos, nada que confirmar
        continue;
      } else {
        throw e;
      }
    }
    let own = 0;
    let max: bigint | null = null;
    const ignored = { other_account: 0, unreadable: 0 };
    for (const m of messages) {
      const a = decodeNotice(m.data);
      if (a === null) {
        ignored.unreadable += 1;
      } else if (ownAccount !== null && a.emailAddress.toLowerCase() !== ownAccount) {
        ignored.other_account += 1;
      } else {
        own += 1;
        const h = BigInt(a.historyId);
        if (max === null || h > max) max = h;
      }
    }
    if (own > 0) c.output(`avisos: ${own} recibidos (historyId máx ${max})`);
    for (const code of ['other_account', 'unreadable'] as const) {
      if (ignored[code] > 0) c.output(`avisos: ${ignored[code]} ignorados (${code})`);
    }
    const inHand = messages.map((m) => m.ackId);
    if (own === 0 && c.now() < nextBackup) {                    // nada que sincronizar
      if (inHand.length === 0) await pause(EMPTY_PAUSE_MS);
      else await confirm(inHand);
      continue;
    }
    const saved = await sync();
    if (c.signal.aborted) return;
    if (!saved) {                                                       // sin ack: se reentrega
      await pause(FAILURE_PAUSE_MS);
      continue;
    }
    await confirm(inHand);                                             // solo lo que ya estaba en la mano al empezar
  }
}
