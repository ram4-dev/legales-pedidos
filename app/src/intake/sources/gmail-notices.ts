import { unexpectedError } from '../errors.ts';

export const PULL_MAX = 100;
export const RENEWAL_MS = 24 * 60 * 60 * 1000;
export const EMPTY_PAUSE_MS = 1_000;
export const FAILURE_PAUSE_MS = 10_000;
export const PULL_CAP_MS = 30_000;

export interface Notice { emailAddress: string; historyId: string }                 // historyId: digits only

// What a Subscriber throws. The message is only code and status: it never carries body, URL, tokens, secrets or resource names.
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

export interface PubSubMessage { ackId: string; data: string }                     // data: base64 (standard or URL) of {"emailAddress","historyId"}
export interface Subscriber {
  pull(max: number, signal: AbortSignal): Promise<PubSubMessage[]>;                 // [] = nothing; throws PubSubError; with an aborted signal throws signal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
export interface WatchClient {
  account(): Promise<string>;                                                       // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiration: number }>;                           // users.watch; expiration in epoch ms
}
export interface Continuous {
  topic: string;                                                                   // opaque: passed as is to watch.watch
  intervalMs: number;                                                             // backup sync and watch retry
  subscriber: Subscriber; watch: WatchClient;
  sync(): Promise<boolean>;                                                 // true = batch saved; false = transient failure already reported (or abort); throws = fatal
  now(): number; wait(ms: number, signal: AbortSignal): Promise<void>;
  output(text: string): void; error(text: string): void; signal: AbortSignal;
}

// A notice is untrusted data: defensive parsing, null = unreadable.
export function decodeNotice(data: string): Notice | null {
  if (data === '') return null;
  let j: unknown;
  try {
    j = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));   // Node's 'base64' accepts both the standard and the URL alphabet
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

// The continuous-mode loop (05 §4.2): renew the watch, sync, pull notices and ack them only after
// saving. It is a single sequential loop: there are never two syncs at once and no lock is needed.
// Returns only when the signal aborts; throws on a fatal error.
export async function runContinuous(c: Continuous): Promise<void> {
  const seconds = Math.round(c.intervalMs / 1000);
  const transient = (e: unknown) => (e as { transient?: unknown } | null)?.transient === true;
  const timedOut = (e: unknown) => e instanceof DOMException && e.name === 'TimeoutError';
  // Only our own errors (GmailError, PubSubError: they have `transient: boolean`) have a fixed message; for the rest, only name and code.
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
      c.output(`watch: valid until ${new Date(expiration).toISOString()}`);
      nextRenewal = c.now() + RENEWAL_MS;
    } catch (e) {
      if (c.signal.aborted) return;
      if (onStart && !transient(e)) throw e;                         // configuration error
      c.error(`${text(e)}; retrying in ${seconds} s`);
      nextRenewal = c.now() + c.intervalMs;
    }
  }

  // The backup deadline resets after any attempt (success or transient failure).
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
      c.error(`${text(e)}; the notices will be redelivered`);
    }
  }

  await renew(true);
  if (c.signal.aborted) return;
  await sync();                                                            // initial sync, with no notices in hand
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
        messages = [];                                                     // the client limit expired: empty pull
      } else if (transient(e)) {
        c.error(`${text(e)}; retrying in ${FAILURE_PAUSE_MS / 1000} s`);
        await pause(FAILURE_PAUSE_MS);
        if (c.signal.aborted) return;
        if (c.now() >= nextBackup) await sync();                    // with Pub/Sub down the backup sync still runs; with no notices, nothing to ack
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
    if (own > 0) c.output(`notices: ${own} received (max historyId ${max})`);
    for (const code of ['other_account', 'unreadable'] as const) {
      if (ignored[code] > 0) c.output(`notices: ${ignored[code]} ignored (${code})`);
    }
    const inHand = messages.map((m) => m.ackId);
    if (own === 0 && c.now() < nextBackup) {                    // nothing to sync
      if (inHand.length === 0) await pause(EMPTY_PAUSE_MS);
      else await confirm(inHand);
      continue;
    }
    const saved = await sync();
    if (c.signal.aborted) return;
    if (!saved) {                                                       // no ack: it is redelivered
      await pause(FAILURE_PAUSE_MS);
      continue;
    }
    await confirm(inHand);                                             // only what was already in hand at the start
  }
}
