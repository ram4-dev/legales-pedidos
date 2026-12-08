import type { PubSubMessage, Subscriber } from '../../src/intake/sources/gmail-notices.ts';

export const TEST_TOPIC = 'projects/test-project/topics/test-topic';

// emailAddress defaults to 'legales@empresa.test'; `raw` is the `data` as is (for unreadable notices).
export type TestNotice = { historyId: string | number; emailAddress?: string } | { raw: string };

// In-memory subscription with the Pub/Sub semantics the loop uses (05 §9.1): what is delivered stays "in flight"
// until the ack, and what is not acked can be redelivered.
export class FakeSubscriber implements Subscriber {
  beforePull: ((n: number) => void) | null = null;   // n = pull call number (from 1)
  max: number[] = [];                             // the `max` of each pull
  signals: AbortSignal[] = [];                        // the signal each pull received
  acks: string[][] = [];                              // ids of each successful ack
  failures: { pull: Error[]; ack: Error[] } = { pull: [], ack: [] };   // the next call takes the first one and throws it
  #log: string[];
  #queue: PubSubMessage[] = [];
  #inFlight = new Map<string, string>();               // ackId -> data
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

  // Whatever is in flight and not acked goes back to the front of the queue, with a new ackId.
  redeliver(): void {
    const round = [...this.#inFlight.values()].map((data) => ({ ackId: this.#newAckId(), data }));
    this.#inFlight.clear();
    this.#queue.unshift(...round);
  }

  get pending(): number {
    return this.#queue.length + this.#inFlight.size;
  }

  async pull(max: number, signal: AbortSignal): Promise<PubSubMessage[]> {
    signal.throwIfAborted();
    this.#pulls += 1;
    if (this.#pulls > 2000) throw new Error('endless loop');
    this.#log.push('pull');
    this.max.push(max);
    this.signals.push(signal);
    this.beforePull?.(this.#pulls);
    signal.throwIfAborted();
    const failure = this.failures.pull.shift();
    if (failure !== undefined) throw failure;
    const delivered = this.#queue.splice(0, max);
    for (const m of delivered) this.#inFlight.set(m.ackId, m.data);
    return delivered;
  }

  async ack(ackIds: readonly string[]): Promise<void> {
    const failure = this.failures.ack.shift();
    if (failure !== undefined) throw failure;
    this.#log.push(`ack ${ackIds.join(',')}`);
    this.acks.push([...ackIds]);
    for (const id of ackIds) this.#inFlight.delete(id);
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
  onWait: ((n: number) => void) | null;   // n = number of waits so far
  advance(ms: number): void;
}

// Manual clock: time only moves with `wait` and `advance`, and no test sleeps.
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
      if (clock.waits.length > 2000) throw new Error('endless loop');
      clock.onWait?.(clock.waits.length);
      signal?.throwIfAborted();
    },
  };
  return clock;
}
