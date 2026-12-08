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

const CURRENT_WATCH = 'watch: valid until 2026-12-13T10:00:00.000Z';

interface Run { output: string[]; error: string[]; rejection: unknown }   // rejection: what runContinuous threw (undefined if it returned)
interface Cycle {
  base: string; mailbox: FakeMailbox; their: FakeSubscriber; clock: FakeClock; log: string[];
  ac: AbortController;   // can be reassigned between runs
  run(o?: { onSave?: () => void }): Promise<Run>;
}

// runContinuous directly against a real database: fake mailbox and subscriber, fake clock (does not sleep).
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

test('CA-P1, CA-P4: the loop does the watch and the initial sync and, on a notice, saves the 12 demo emails and only then acks', async () => {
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
      'gmail initial: historyId - -> 1000; 0 read (0 processed, 0 already processed, 0 errors), 0 skipped',
      'notices: 1 received (max historyId 1012)',
      'gmail incremental: historyId 1000 -> 1012; 12 read (12 processed, 0 already processed, 0 errors), 0 skipped',
    ];
    const positions = lines.map((l) => r.output.indexOf(l));
    assert.ok(positions.every((i) => i >= 0), `missing lines: ${JSON.stringify(r.output)}`);
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b));

    assert.deepEqual(p.their.acks, [['test-ack-1']]);
    assert.deepEqual(p.log, ['pull', 'save', 'ack test-ack-1', 'pull']);
    assert.equal(cursor(p.base), '1012');
    assert.equal(result(p.base), JSON.stringify(processInbox(emails)));
  });
});

test('CA-P5: if saving the batch fails the loop rejects without acking, and on the next run the redelivered notice is saved', async () => {
  await withCycle(async (p) => {
    p.their.beforePull = (n) => {
      if (n === 1) {
        p.mailbox.add('a', email('a'));
        p.their.publish({ historyId: '1001' });
      }
      if (n === 3) p.ac.abort();
    };
    let failures = 1;
    const failure = new Error('test failure');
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

test('CA-P5: a transient sync failure does not ack, is reported, and the redelivery saves and acks', async () => {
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
        assert.deepEqual(p.their.acks, [], 'nothing acked after the failure');
        p.mailbox.failIn = null;
        p.their.redeliver();
      }
    };
    const r = await p.run();
    assert.equal(r.rejection, undefined);
    assert.deepEqual(r.error, ['Gmail: network; retrying in 60 s']);
    assert.ok(p.clock.waits.includes(10_000));
    assert.deepEqual(p.their.acks, [['test-ack-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(requests(p.base), 1);
  });
});

test('CA-P6: repeated, redelivered and lower-historyId notices do not duplicate requests', async () => {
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
        p.their.publish({ historyId: '1013' });   // the same notice arrives again after being acked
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
      'gmail initial: historyId - -> 1000; 0 read (0 processed, 0 already processed, 0 errors), 0 skipped',
      'gmail incremental: historyId 1000 -> 1003; 3 read (3 processed, 0 already processed, 0 errors), 0 skipped',
    ]);
  });
});

test('CA-P10: with no notices, the backup sync saves an email that never had a notice and acks nothing', async () => {
  await withCycle(async (p) => {
    const start = p.clock.now();
    const backups: number[] = [];
    const history = p.mailbox.history.bind(p.mailbox);
    p.mailbox.history = (since, page) => {
      backups.push(p.clock.now() - start);
      return history(since, page);
    };
    p.clock.onWait = (n) => {
      if (n === 10) p.mailbox.add('a', email('a'));   // without publishing any notice
      if (n === 70) p.ac.abort();
    };
    const r = await p.run();
    assert.equal(r.rejection, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(backups, [60_000], 'only the backup syncs');
    assert.deepEqual(p.their.acks, []);
    assert.equal(cursor(p.base), '1001');
    assert.equal(requests(p.base), 1);
    assert.ok(p.clock.waits.every((ms) => ms === 1000), 'only empty-pull pauses');
    assert.ok(r.output.includes('gmail incremental: historyId 1000 -> 1001; 1 read (1 processed, 0 already processed, 0 errors), 0 skipped'));
    assert.ok(!r.output.some((l) => l.startsWith('notices:')));
  });
});

test('CA-P5, CA-P12: if the signal arrives during the sync that saves, nothing is acked and the redelivery does not duplicate', async () => {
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
    assert.equal(cursor(p.base), '1001', 'the batch was saved');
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
    assert.ok(!second.output.some((l) => l.startsWith('gmail ')), 'nothing to report');
  });
});
