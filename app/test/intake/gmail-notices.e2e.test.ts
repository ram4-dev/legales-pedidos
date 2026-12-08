import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEMO } from './test-paths.ts';
import { readInbox } from '../../src/intake/inbox.ts';
import { processInbox } from '../../src/intake/intake.ts';
import { runContinuous } from '../../src/intake/sources/gmail-notices.ts';
import { GmailError } from '../../src/intake/sources/gmail-http.ts';
import { SOURCE } from '../../src/intake/sources/gmail.ts';
import { openStore } from '../../src/intake/store.ts';
import type { Store } from '../../src/intake/store.ts';
import { FakeMailbox, email, demo } from './fake-mailbox.ts';
import { fakeClock, FakeSubscriber, TEST_TOPIC } from './fake-subscriber.ts';
import type { FakeClock } from './fake-subscriber.ts';
import { createRound } from './test-round.ts';

const CURRENT_WATCH = 'watch: vigente hasta 2026-12-13T10:00:00.000Z';

interface Run { output: string[]; error: string[]; rejection: unknown }   // rechazo: lo que lanzó correrContinuo (undefined si volvió)
interface Cycle {
  base: string; mailbox: FakeMailbox; their: FakeSubscriber; clock: FakeClock; log: string[];
  ac: AbortController;   // reasignable entre corridas
  run(o?: { onSave?: () => void }): Promise<Run>;
}

// correrContinuo directo contra una base real: buzón y suscriptor falsos, reloj falso (no duerme).
async function withCycle(fn: (p: Cycle) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'notices-'));
  const log: string[] = [];
  const p: Cycle = {
    base: join(tmp, 'b.sqlite'), mailbox: new FakeMailbox(), their: new FakeSubscriber(log), clock: fakeClock(),
    log, ac: new AbortController(),
    run: async (o = {}) => {
      const output: string[] = [];
      const error: string[] = [];
      let rejection: unknown;
      const store = openStore(p.base);
      try {
        const process = store.processNew.bind(store);
        store.processNew = (batch) => {
          if (batch.messages.length > 0) {
            log.push('save');
            o.onSave?.();
          }
          return process(batch);
        };
        const signal = p.ac.signal;
        const fnOutput = (t: string) => { output.push(t); };
        const errorFn = (t: string) => { error.push(t); };
        try {
          await runContinuous({
            topic: TEST_TOPIC, intervalMs: 60_000, subscriber: p.their, watch: p.mailbox,
            sync: createRound({ client: p.mailbox, destination: store, output: fnOutput, error: errorFn, signal, seconds: 60 }),
            now: p.clock.now, wait: p.clock.wait, output: fnOutput, error: errorFn, signal,
          });
        } catch (e) {
          rejection = e;
        }
      } finally {
        store.close();
      }
      return { output, error, rejection };
    },
  };
  try {
    await fn(p);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function readBase<T>(base: string, fn: (store: Store) => T): T {
  const store = openStore(base);
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

const cursor = (base: string) => readBase(base, (s) => s.readCursor(SOURCE));
const requests = (base: string) => readBase(base, (s) => s.readResult().requests.length);
const result = (base: string) => JSON.stringify(readBase(base, (s) => s.readResult()));

test('CA-P1, CA-P4: el ciclo hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma', async () => {
  const emails = (await readInbox(DEMO)).messages.filter((m) => m.channel === 'email');
  assert.equal(emails.length, 12);
  await withCycle(async (p) => {
    p.their.beforePull = (n) => {
      if (n === 1) {
        for (const c of demo()) p.mailbox.add(c.id, c.content);
        p.their.publish({ historyId: '1012' });
      }
      if (n === 2) p.ac.abort();
    };
    const r = await p.run();
    assert.equal(r.rejection, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(p.mailbox.watches, [TEST_TOPIC]);

    const lines = [
      CURRENT_WATCH,
      'gmail initial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos',
      'avisos: 1 recibidos (historyId máx 1012)',
      'gmail incremental: historyId 1000 -> 1012; 12 leídos (12 procesados, 0 ya procesados, 0 errores), 0 omitidos',
    ];
    const positions = lines.map((l) => r.output.indexOf(l));
    assert.ok(positions.every((i) => i >= 0), `faltan líneas: ${JSON.stringify(r.output)}`);
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b));

    assert.deepEqual(p.their.acks, [['test-ack-1']]);
    assert.deepEqual(p.log, ['pull', 'save', 'ack test-ack-1', 'pull']);
    assert.equal(cursor(p.base), '1012');
    assert.equal(result(p.base), JSON.stringify(processInbox(emails)));
  });
});

test('CA-P5: si guardar la tanda falla el ciclo rechaza sin confirmar y al volver a correrlo el aviso reentregado se guarda', async () => {
  await withCycle(async (p) => {
    p.their.beforePull = (n) => {
      if (n === 1) {
        p.mailbox.add('a', email('a'));
        p.their.publish({ historyId: '1001' });
      }
      if (n === 3) p.ac.abort();
    };
    let failures = 1;
    const failure = new Error('fallo de prueba');
    const onSave = () => {
      if (failures > 0) {
        failures -= 1;
        throw failure;
      }
    };
    const first = await p.run({ onSave });
    assert.equal(first.rejection, failure);
    assert.deepEqual(p.their.acks, []);
    assert.equal(cursor(p.base), '1000');

    p.their.redeliver();
    p.ac = new AbortController();
    const second = await p.run({ onSave });
    assert.equal(second.rejection, undefined);
    assert.deepEqual(second.error, []);
    assert.deepEqual(p.their.acks, [['test-ack-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(requests(p.base), 1);
    assert.equal(p.their.pending, 0);
  });
});

test('CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma', async () => {
  await withCycle(async (p) => {
    p.their.beforePull = (n) => {
      if (n === 1) {
        p.mailbox.add('a', email('a'));
        p.mailbox.failIn = 'a';
        p.mailbox.error = () => new GmailError('network', null);
        p.their.publish({ historyId: '1001' });
      }
      if (n === 3) p.ac.abort();
    };
    p.clock.onWait = (n) => {
      if (n === 1) {
        assert.deepEqual(p.their.acks, [], 'nada confirmado tras el fallo');
        p.mailbox.failIn = null;
        p.their.redeliver();
      }
    };
    const r = await p.run();
    assert.equal(r.rejection, undefined);
    assert.deepEqual(r.error, ['Gmail: network; se reintenta en 60 s']);
    assert.ok(p.clock.waits.includes(10_000));
    assert.deepEqual(p.their.acks, [['test-ack-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(requests(p.base), 1);
  });
});

test('CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos', async () => {
  await withCycle(async (p) => {
    let before = '';
    p.their.beforePull = (n) => {
      if (n === 1) {
        p.mailbox.add('a', email('a'));
        p.mailbox.add('b', email('b', '10:05'));
        p.mailbox.add('c', email('c', '10:10'));
        p.their.publish({ historyId: '1013' });
        p.their.publish({ historyId: '1013' });
        p.their.publish({ historyId: '1010' });
      }
      if (n === 4) p.ac.abort();
    };
    p.clock.onWait = (n) => {
      if (n === 1) {
        before = result(p.base);
        p.their.publish({ historyId: '1013' });   // el mismo aviso llega de nuevo después de confirmado
      }
    };
    const r = await p.run();
    assert.equal(r.rejection, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(p.their.acks, [
      ['test-ack-1', 'test-ack-2', 'test-ack-3'],
      ['test-ack-4'],
    ]);
    assert.ok(before.length > 2);
    assert.equal(result(p.base), before);
    assert.equal(cursor(p.base), '1003');
    assert.deepEqual(r.output.filter((l) => l.startsWith('gmail ')), [
      'gmail initial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos',
      'gmail incremental: historyId 1000 -> 1003; 3 leídos (3 procesados, 0 ya procesados, 0 errores), 0 omitidos',
    ]);
  });
});

test('CA-P10: sin avisos, el respaldo guarda un mail del que nunca hubo aviso y no confirma nada', async () => {
  await withCycle(async (p) => {
    const start = p.clock.now();
    const backups: number[] = [];
    const history = p.mailbox.history.bind(p.mailbox);
    p.mailbox.history = (since, page) => {
      backups.push(p.clock.now() - start);
      return history(since, page);
    };
    p.clock.onWait = (n) => {
      if (n === 10) p.mailbox.add('a', email('a'));   // sin publicar ningún aviso
      if (n === 70) p.ac.abort();
    };
    const r = await p.run();
    assert.equal(r.rejection, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(backups, [60_000], 'solo el respaldo sincroniza');
    assert.deepEqual(p.their.acks, []);
    assert.equal(cursor(p.base), '1001');
    assert.equal(requests(p.base), 1);
    assert.ok(p.clock.waits.every((ms) => ms === 1000), 'solo pausas de pull vacío');
    assert.ok(r.output.includes('gmail incremental: historyId 1000 -> 1001; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos'));
    assert.ok(!r.output.some((l) => l.startsWith('notices:')));
  });
});

test('CA-P5, CA-P12: si la señal llega durante la sincronización que guarda, no se confirma y la reentrega no duplica', async () => {
  await withCycle(async (p) => {
    p.their.beforePull = (n) => {
      if (n === 1) {
        p.mailbox.add('a', email('a'));
        p.their.publish({ historyId: '1001' });
      }
    };
    const first = await p.run({ onSave: () => p.ac.abort() });
    assert.equal(first.rejection, undefined);
    assert.deepEqual(p.their.acks, []);
    assert.equal(cursor(p.base), '1001', 'la tanda sí se guardó');
    assert.equal(requests(p.base), 1);
    assert.equal(p.their.pending, 1);

    p.ac = new AbortController();
    p.their.redeliver();
    p.their.beforePull = (n) => { if (n === 3) p.ac.abort(); };
    const second = await p.run();
    assert.equal(second.rejection, undefined);
    assert.deepEqual(p.their.acks, [['test-ack-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(requests(p.base), 1);
    assert.equal(p.their.pending, 0);
    assert.ok(!second.output.some((l) => l.startsWith('gmail ')), 'no hay nada que informar');
  });
});
