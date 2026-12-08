import type { PubSubMessage, Subscriber } from '../../src/intake/sources/gmail-notices.ts';

export const TEST_TOPIC = 'projects/test-project/topics/test-topic';

// emailAddress por defecto 'legales@empresa.test'; `crudo` es el `data` tal cual (para avisos ilegibles).
export type TestNotice = { historyId: string | number; emailAddress?: string } | { raw: string };

// Suscripción en memoria con la semántica de Pub/Sub que usa el ciclo (05 §9.1): lo entregado queda «en vuelo»
// hasta el ack, y lo que no se confirma se puede reentregar.
export class FakeSubscriber implements Subscriber {
  beforePull: ((n: number) => void) | null = null;   // n = número de llamada a pull (desde 1)
  max: number[] = [];                             // el `max` de cada pull
  signals: AbortSignal[] = [];                        // la señal que recibió cada pull
  acks: string[][] = [];                              // ids de cada ack exitoso
  failures: { pull: Error[]; ack: Error[] } = { pull: [], ack: [] };   // la próxima llamada saca el primero y lo lanza
  #log: string[];
  #queue: PubSubMessage[] = [];
  #enVuelo = new Map<string, string>();               // ackId -> data
  #next = 0;
  #pulls = 0;

  constructor(log: string[] = []) {
    this.#log = log;
  }

  publish(a: TestNotice): string {
    const data = 'raw' in a
      ? a.raw
      : Buffer.from(JSON.stringify({ emailAddress: a.emailAddress ?? 'legales@empresa.test', historyId: a.historyId })).toString('base64');
    const ackId = this.#newAckId();
    this.#queue.push({ ackId, data });
    return ackId;
  }

  // Lo que está en vuelo sin confirmar vuelve al principio de la cola, con ackId nuevo.
  redeliver(): void {
    const round = [...this.#enVuelo.values()].map((data) => ({ ackId: this.#newAckId(), data }));
    this.#enVuelo.clear();
    this.#queue.unshift(...round);
  }

  get pending(): number {
    return this.#queue.length + this.#enVuelo.size;
  }

  async pull(max: number, signal: AbortSignal): Promise<PubSubMessage[]> {
    signal.throwIfAborted();
    this.#pulls += 1;
    if (this.#pulls > 2000) throw new Error('bucle sin fin');
    this.#log.push('pull');
    this.max.push(max);
    this.signals.push(signal);
    this.beforePull?.(this.#pulls);
    signal.throwIfAborted();
    const failure = this.failures.pull.shift();
    if (failure !== undefined) throw failure;
    const delivered = this.#queue.splice(0, max);
    for (const m of delivered) this.#enVuelo.set(m.ackId, m.data);
    return delivered;
  }

  async ack(ackIds: readonly string[]): Promise<void> {
    const failure = this.failures.ack.shift();
    if (failure !== undefined) throw failure;
    this.#log.push(`ack ${ackIds.join(',')}`);
    this.acks.push([...ackIds]);
    for (const id of ackIds) this.#enVuelo.delete(id);
  }

  #newAckId(): string {
    this.#next += 1;
    return `test-ack-${this.#next}`;
  }
}

export interface FakeClock {
  now(): number;
  wait(ms: number, signal?: AbortSignal): Promise<void>;
  waits: number[];
  onWait: ((n: number) => void) | null;   // n = cantidad de esperas hasta ahora
  advance(ms: number): void;
}

// Reloj a mano: el tiempo solo avanza con `esperar` y `avanzar`, y ningún test duerme.
export function fakeClock(start = Date.UTC(2026, 11, 6, 10, 0, 0)): FakeClock {
  let t = start;
  const clock: FakeClock = {
    now: () => t,
    waits: [],
    onWait: null,
    advance: (ms) => { t += ms; },
    wait: async (ms, signal) => {
      signal?.throwIfAborted();
      clock.waits.push(ms);
      t += ms;
      if (clock.waits.length > 2000) throw new Error('bucle sin fin');
      clock.onWait?.(clock.waits.length);
      signal?.throwIfAborted();
    },
  };
  return clock;
}
