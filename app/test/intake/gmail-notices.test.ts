import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runContinuous, decodeNotice, PubSubError, FAILURE_PAUSE_MS, EMPTY_PAUSE_MS, RENEWAL_MS, pullCap,
} from '../../src/intake/sources/gmail-notices.ts';
import type { Continuous } from '../../src/intake/sources/gmail-notices.ts';
import { GmailError } from '../../src/intake/sources/gmail-http.ts';
import { FakeMailbox } from './fake-mailbox.ts';
import { fakeClock, FakeSubscriber, TEST_TOPIC } from './fake-subscriber.ts';

test('CA-P9: decodeNotice reads standard and URL base64, accepts a text or numeric historyId and rejects unreadable data', () => {
  const encode = (o: unknown, format: 'base64' | 'base64url' = 'base64') => Buffer.from(JSON.stringify(o)).toString(format);
  const base = { emailAddress: 'legales@empresa.test', historyId: '1013' };
  const expected = { emailAddress: 'legales@empresa.test', historyId: '1013' };

  assert.deepEqual(decodeNotice(encode(base)), expected);
  assert.deepEqual(decodeNotice(encode(base, 'base64url')), expected);

  // With padding that forces the '+' and '/' characters of the standard alphabet (and '-' and '_' of the URL one).
  const padding = { ...base, extra: '>>>???~~~' };
  assert.match(encode(padding), /[+/]/);
  assert.match(encode(padding, 'base64url'), /[-_]/);
  assert.deepEqual(decodeNotice(encode(padding)), expected);
  assert.deepEqual(decodeNotice(encode(padding, 'base64url')), expected);

  assert.deepEqual(decodeNotice(encode({ ...base, historyId: 1013 })), expected);
  assert.deepEqual(decodeNotice(encode({ ...base, historyId: 0 })), { emailAddress: 'legales@empresa.test', historyId: '0' });

  const unreadable: [string, string][] = [
    ['empty', ''],
    ['neither base64 nor JSON', '!!!no-base64!!!'],
    ['array', encode([])],
    ['empty object', encode({})],
    ['no historyId', encode({ emailAddress: 'legales@empresa.test' })],
    ['no emailAddress', encode({ historyId: '1013' })],
    ['non-numeric historyId', encode({ ...base, historyId: 'abc' })],
    ['negative historyId', encode({ ...base, historyId: -1 })],
    ['decimal historyId', encode({ ...base, historyId: 1.5 })],
    ['historyId too long', encode({ ...base, historyId: '1'.repeat(21) })],
    ['empty emailAddress', encode({ ...base, emailAddress: '' })],
    ['emailAddress is not text', encode({ ...base, emailAddress: 7 })],
    ['JSON that is not an object', encode('hola')],
    ['null', encode(null)],
  ];
  for (const [testCase, data] of unreadable) assert.equal(decodeNotice(data), null, testCase);
});

const EXPIRES = 'watch: valid until 2026-12-13T10:00:00.000Z';
const HOUR = 60 * 60 * 1000;

// A Continuous built from doubles: the fake mailbox acts as WatchClient, `sync` is a spy that uses no store and
// everything (subscriber, watch, output) writes to the same log. Each test stops the loop with `ac.abort()`.
function build(intervalMs = 60_000) {
  const log: string[] = [];
  const ac = new AbortController();
  const their = new FakeSubscriber(log);
  const clock = fakeClock();
  const mailbox = new FakeMailbox();
  const output: string[] = [];
  const error: string[] = [];
  const e = { syncs: 0, start: clock.now() };
  const c: Continuous = {
    topic: TEST_TOPIC, intervalMs, subscriber: their,
    watch: {
      account: async () => { log.push('account'); return mailbox.account(); },
      watch: async (topic) => { log.push('watch'); return mailbox.watch(topic); },
    },
    sync: async () => { e.syncs += 1; log.push('sync'); return true; },
    now: clock.now, wait: clock.wait,
    output: (t) => { output.push(t); log.push(`output: ${t}`); },
    error: (t) => { error.push(t); },
    signal: ac.signal,
  };
  const noOutput = () => log.filter((l) => !l.startsWith('output: '));
  return { c, ac, their, clock, mailbox, output, error, log, noOutput, e, run: () => runContinuous(c) };
}

test('CA-P18: PubSubError has a fixed code message and only network and quota_or_server are transient', () => {
  assert.equal(new PubSubError('network', null).message, 'Pub/Sub: network');
  assert.equal(new PubSubError('permission', 403).message, 'Pub/Sub: permission (HTTP 403)');
  for (const code of ['network', 'quota_or_server', 'not_authorized', 'permission', 'not_exists', 'http'] as const) {
    const e = new PubSubError(code, null);
    assert.equal(e.transient, code === 'network' || code === 'quota_or_server', code);
    assert.equal(e.code, code);
    assert.equal(e.name, 'PubSubError');
    assert.ok(e instanceof Error);
    assert.equal(e.cause, undefined);
  }
});

test('CA-P1: on start it reads the account, calls watch with the topic, prints the expiration and syncs before the first pull', async () => {
  const t = build();
  t.their.beforePull = () => { t.ac.abort(); };
  await t.run();
  assert.deepEqual(t.log, ['account', 'watch', `output: ${EXPIRES}`, 'sync', 'pull']);
  assert.deepEqual(t.mailbox.watches, [TEST_TOPIC]);
  assert.equal(new Date(t.mailbox.expiration).toISOString(), '2026-12-13T10:00:00.000Z');
  assert.deepEqual(t.error, []);
});

test('CA-P2: renews the watch at 24 h and not before', async () => {
  const t = build(60_000);
  t.clock.onWait = (n) => {
    if (n === 1) {
      assert.equal(t.mailbox.watches.length, 1);
      t.clock.advance(23 * HOUR + 59 * 60_000);
    } else if (n === 2) {
      assert.equal(t.mailbox.watches.length, 1);   // 23 h 59 min: not yet
      t.clock.advance(2 * 60_000);
    }
  };
  t.their.beforePull = () => {
    if (t.mailbox.watches.length === 2) t.ac.abort();   // the renewal happens before pulling notices
  };
  await t.run();
  assert.equal(t.mailbox.watches.length, 2);
  assert.deepEqual(t.mailbox.watches, [TEST_TOPIC, TEST_TOPIC]);
  assert.equal(t.mailbox.accounts, 1);
  assert.deepEqual(t.output.filter((l) => l.startsWith('watch:')), [EXPIRES, EXPIRES]);
  assert.deepEqual(t.error, []);
  assert.equal(RENEWAL_MS, 24 * HOUR);
});

test('CA-P3: a non-transient error on start stops; transient errors and failed renewals are reported and retried after the interval', async () => {
  // (a) configuration error on start: throws, does not sync or pull notices.
  const a = build();
  const permission = new GmailError('permission', 403);
  a.mailbox.watchFailure = () => permission;
  await assert.rejects(a.run(), (e: unknown) => e === permission);
  assert.equal(a.e.syncs, 0);
  assert.ok(!a.log.includes('pull'));

  // (b) transient error on start: reported, the initial sync runs and the watch is retried after 60 s.
  const b = build(60_000);
  b.mailbox.watchFailure = () => { b.mailbox.watchFailure = null; return new GmailError('network', null); };
  b.their.beforePull = (n) => {
    if (n === 1) {
      assert.deepEqual(b.error, ['Gmail: network; retrying in 60 s']);
      assert.equal(b.e.syncs, 1);
      assert.equal(b.mailbox.watches.length, 1);
    }
    if (b.mailbox.watches.length === 2) {
      assert.ok(b.clock.now() - b.e.start >= 60_000);
      b.ac.abort();
    }
  };
  await b.run();
  assert.deepEqual(b.error, ['Gmail: network; retrying in 60 s']);
  assert.deepEqual(b.output.filter((l) => l.startsWith('watch:')), [EXPIRES]);

  // (c) failed renewal at 24 h (not transient): reported, does not throw, retried after 60 s.
  const c = build(60_000);
  c.clock.onWait = (n) => {
    if (n === 1) {
      c.clock.advance(24 * HOUR);
      c.mailbox.watchFailure = () => new GmailError('permission', 403);
    } else if (n === 2) {
      assert.deepEqual(c.error, ['Gmail: permission (HTTP 403); retrying in 60 s']);
      assert.equal(c.mailbox.watches.length, 2);
      c.clock.advance(60_000);
      c.mailbox.watchFailure = null;
    }
  };
  c.their.beforePull = () => {
    if (c.mailbox.watches.length === 3) c.ac.abort();
  };
  await c.run();
  assert.deepEqual(c.error, ['Gmail: permission (HTTP 403); retrying in 60 s']);
  assert.deepEqual(c.output.filter((l) => l.startsWith('watch:')), [EXPIRES, EXPIRES]);
});

test('CA-P4: a notice for our account triggers a sync and is acked after it', async () => {
  const t = build();
  t.their.beforePull = (n) => {
    if (n === 1) t.their.publish({ historyId: '1013' });
    if (n === 2) t.ac.abort();
  };
  await t.run();
  assert.deepEqual(t.noOutput(), ['account', 'watch', 'sync', 'pull', 'sync', 'ack test-ack-1', 'pull']);
  assert.deepEqual(t.their.acks, [['test-ack-1']]);
  assert.ok(t.output.includes('notices: 1 received (max historyId 1013)'));
});

test('CA-P5: if the sync returns false or throws, nothing is acked', async () => {
  // (a) false: the notice stays unacked, it waits 10 s and the redelivery is acked with its new ackId.
  const a = build();
  let calls = 0;
  a.c.sync = async () => { calls += 1; return calls !== 2; };
  a.their.beforePull = (n) => {
    if (n === 1) a.their.publish({ historyId: '1013' });
    if (n === 2) {
      assert.deepEqual(a.their.acks, []);
      assert.ok(a.clock.waits.includes(FAILURE_PAUSE_MS));
      assert.equal(a.their.pending, 1);
      a.their.redeliver();
    }
    if (n === 3) a.ac.abort();
  };
  await a.run();
  assert.equal(calls, 3);
  assert.deepEqual(a.their.acks, [['test-ack-2']]);

  // (b) throws: fatal error, nothing acked.
  const b = build();
  let times = 0;
  const failure = new Error('test failure');
  b.c.sync = async () => { times += 1; if (times === 2) throw failure; return true; };
  b.their.beforePull = (n) => {
    if (n === 1) b.their.publish({ historyId: '1013' });
  };
  await assert.rejects(b.run(), (e: unknown) => e === failure);
  assert.deepEqual(b.their.acks, []);
});

test('CA-P7: a burst of notices causes a single sync and all are acked', async () => {
  const t = build();
  t.their.publish({ historyId: '1005' });
  t.their.publish({ historyId: '1009' });
  t.their.publish({ historyId: 1007 });
  t.their.beforePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.run();
  assert.equal(t.e.syncs, 2);   // the initial one and one for the three notices
  assert.ok(t.output.includes('notices: 3 received (max historyId 1009)'));
  assert.deepEqual(t.their.acks, [['test-ack-1', 'test-ack-2', 'test-ack-3']]);
  assert.equal(t.their.max[0], 100);

  // More than 100: the first pull delivers 100 and the second 30, with one sync each.
  const g = build();
  for (let i = 0; i < 130; i++) g.their.publish({ historyId: String(2000 + i) });
  g.their.beforePull = (n) => { if (n === 3) g.ac.abort(); };
  await g.run();
  assert.equal(g.e.syncs, 3);
  assert.deepEqual(g.their.acks.map((x) => x.length), [100, 30]);
  assert.ok(g.output.includes('notices: 100 received (max historyId 2099)'));
  assert.ok(g.output.includes('notices: 30 received (max historyId 2129)'));
});

test('CA-P8: whatever arrives during a sync is handled in a second one and there are never two at once', async () => {
  const t = build();
  t.their.publish({ historyId: '1013' });
  let inProgress = 0, maxInProgress = 0, calls = 0;
  t.c.sync = async () => {
    calls += 1;
    inProgress += 1;
    maxInProgress = Math.max(maxInProgress, inProgress);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    if (calls === 2) {   // the one triggered by the first notice: two more arrive during it
      t.their.publish({ historyId: '1014' });
      t.their.publish({ historyId: '1015' });
    }
    for (let i = 0; i < 5; i++) await Promise.resolve();
    inProgress -= 1;
    return true;
  };
  t.their.beforePull = (n) => { if (n === 3) t.ac.abort(); };
  await t.run();
  assert.equal(maxInProgress, 1);
  assert.equal(calls, 3);   // the initial one and two for notices
  assert.deepEqual(t.their.acks, [['test-ack-1'], ['test-ack-2', 'test-ack-3']]);
});

test('CA-P9: notices for another account or unreadable ones do not sync, are acked and are reported with count and code', async () => {
  const t = build();
  t.their.publish({ historyId: '1013', emailAddress: 'Legales@Empresa.test' });
  t.their.publish({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
  t.their.publish({ raw: '!!!' });
  t.their.beforePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.run();
  assert.equal(t.e.syncs, 2);
  assert.deepEqual(t.their.acks, [['test-ack-1', 'test-ack-2', 'test-ack-3']]);
  assert.deepEqual(t.output.filter((l) => l.startsWith('notices:')), [
    'notices: 1 received (max historyId 1013)', 'notices: 1 ignored (other_account)', 'notices: 1 ignored (unreadable)',
  ]);

  // Only ignorable ones and the backup not yet due: no new sync, immediate ack and no pause.
  const s = build();
  s.their.beforePull = (n) => {
    if (n === 1) {
      s.their.publish({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
      s.their.publish({ raw: '!!!' });
    }
    if (n === 2) {
      assert.deepEqual(s.clock.waits, []);
      s.ac.abort();
    }
  };
  await s.run();
  assert.equal(s.e.syncs, 1);
  assert.deepEqual(s.noOutput(), ['account', 'watch', 'sync', 'pull', 'ack test-ack-1,test-ack-2', 'pull']);
  assert.deepEqual(s.output.filter((l) => l.startsWith('notices:')), ['notices: 1 ignored (other_account)', 'notices: 1 ignored (unreadable)']);
});

test('CA-P10: with no notices it syncs every interval counted from the end of the last sync, and an empty pull waits 1 s', async () => {
  const t = build(60_000);
  const starts: number[] = [];
  t.c.sync = async () => { starts.push(t.clock.now()); return true; };
  t.clock.onWait = (n) => { if (n === 130) t.ac.abort(); };
  await t.run();
  assert.deepEqual(starts.map((x) => x - t.e.start), [0, 60_000, 120_000]);
  assert.ok(t.clock.waits.every((ms) => ms === EMPTY_PAUSE_MS));
  assert.equal(t.clock.waits.length, 130);

  // The interval counts from the end: with a sync that takes 5 s, the next one starts 60 s after it ends.
  const l = build(60_000);
  const segments: { start: number; end: number }[] = [];
  l.c.sync = async () => {
    const start = l.clock.now();
    l.clock.advance(5_000);
    segments.push({ start, end: l.clock.now() });
    return true;
  };
  l.clock.onWait = (n) => { if (n === 140) l.ac.abort(); };
  await l.run();
  assert.ok(segments.length >= 2);
  for (let i = 1; i < segments.length; i++) {
    assert.ok((segments[i]?.start ?? 0) - (segments[i - 1]?.end ?? 0) >= 60_000);
  }
});

test('CA-P10: pullCap bounds the pull between 1 s and 30 s, and a timed-out pull counts as empty', async () => {
  assert.equal(pullCap(0), 1_000);
  assert.equal(pullCap(5_000), 5_000);
  assert.equal(pullCap(60_000), 30_000);
  assert.equal(pullCap(-5), 1_000);

  const t = build();
  t.their.failures.pull.push(new DOMException('time', 'TimeoutError'));
  t.their.beforePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.run();
  assert.deepEqual(t.error, []);
  assert.deepEqual(t.clock.waits, [EMPTY_PAUSE_MS]);
  assert.equal(t.e.syncs, 1);
  assert.deepEqual(t.noOutput().slice(-2), ['pull', 'pull']);
});

test('CA-P10: each pull gets its own signal with a time limit that aborts with TimeoutError without stopping the loop', async () => {
  // AbortSignal.timeout uses an internal timer that mock.timers does not control: it is replaced by a manual control
  // that records the requested limit, so the test does not really sleep.
  const caps: number[] = [];
  const expirations: AbortController[] = [];
  mock.method(AbortSignal, 'timeout', (ms: number) => {
    caps.push(ms);
    const control = new AbortController();
    expirations.push(control);
    return control.signal;
  });
  try {
    const t = build(60_000);
    t.their.beforePull = (n) => {
      if (n === 1) {
        assert.deepEqual(caps, [30_000]);                  // min(time left until backup, 30 s)
      } else {
        const signal = t.their.signals[0];
        assert.ok(signal !== undefined);
        assert.notEqual(signal, t.c.signal);                  // not the loop's signal
        assert.equal(signal.aborted, false);
        expirations[0]?.abort(new DOMException('time', 'TimeoutError'));
        assert.equal(signal.aborted, true);                  // the limit expires: the pull aborts...
        assert.equal((signal.reason as DOMException).name, 'TimeoutError');
        assert.equal(t.c.signal.aborted, false);             // ...but the loop goes on
        t.ac.abort();
      }
    };
    await t.run();
    assert.equal(t.their.signals.length, 2);
  } finally {
    mock.restoreAll();
  }
});

test('CA-P3: if account() failed on start, every readable notice counts as ours: it syncs and acks afterwards', async () => {
  const t = build();
  t.c.watch.account = async () => { t.log.push('account'); throw new GmailError('network', null); };
  t.their.beforePull = (n) => {
    if (n === 1) t.their.publish({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
    if (n === 2) t.ac.abort();
  };
  await t.run();
  assert.deepEqual(t.error, ['Gmail: network; retrying in 60 s']);
  assert.equal(t.e.syncs, 2);                                 // the initial one and the notice's
  assert.deepEqual(t.noOutput(), ['account', 'sync', 'pull', 'sync', 'ack test-ack-1', 'pull']);
  assert.deepEqual(t.output.filter((l) => l.startsWith('notices:')), ['notices: 1 received (max historyId 1013)']);
});

test('CA-P11: a transient pull or ack error is reported and the loop goes on; a non-transient one stops it', async () => {
  const p = build();
  p.their.failures.pull.push(new PubSubError('network', null));
  p.their.beforePull = (n) => { if (n === 2) p.ac.abort(); };
  await p.run();
  assert.deepEqual(p.error, ['Pub/Sub: network; retrying in 10 s']);
  assert.deepEqual(p.clock.waits, [10_000]);

  const a = build();
  a.their.failures.ack.push(new PubSubError('quota_or_server', 503));
  a.their.beforePull = (n) => {
    if (n === 1) a.their.publish({ historyId: '1013' });
    if (n === 2) a.ac.abort();
  };
  await a.run();
  assert.deepEqual(a.error, ['Pub/Sub: quota_or_server (HTTP 503); the notices will be redelivered']);
  assert.deepEqual(a.their.acks, []);
  assert.equal(a.their.pending, 1);

  const fatalPull = build();
  const permission = new PubSubError('permission', 403);
  fatalPull.their.failures.pull.push(permission);
  fatalPull.their.beforePull = (n) => { if (n === 2) fatalPull.ac.abort(); };   // an abort the loop cannot swallow: if it does not stop on the 1st pull, it ends without error
  await assert.rejects(fatalPull.run(), (e: unknown) => e === permission);

  const fatalAck = build();
  const notExists = new PubSubError('not_exists', 404);
  fatalAck.their.failures.ack.push(notExists);
  fatalAck.their.publish({ historyId: '1013' });
  fatalAck.their.beforePull = (n) => { if (n === 2) fatalAck.ac.abort(); };
  await assert.rejects(fatalAck.run(), (e: unknown) => e === notExists);
});

test('CA-P11: with Pub/Sub down for a long time the backup sync runs every interval', async () => {
  const p = build(60_000);
  p.their.beforePull = () => { throw new PubSubError('network', null); };
  p.clock.onWait = () => { if (p.clock.now() - p.e.start >= 600_000) p.ac.abort(); };
  await p.run();
  assert.ok(p.e.syncs >= 10 && p.e.syncs <= 11, `syncs: ${p.e.syncs}`);   // the initial one and one per interval, not one per failure
  assert.ok(p.error.every((t) => t === 'Pub/Sub: network; retrying in 10 s'));
  assert.deepEqual(p.their.acks, []);

  // With the signal aborted during the pause and the backup due, it does not sync.
  const q = build(60_000);
  q.their.beforePull = () => { throw new PubSubError('network', null); };
  q.clock.onWait = () => { q.clock.advance(70_000); q.ac.abort(); };
  await q.run();
  assert.equal(q.e.syncs, 1);
  assert.deepEqual(q.their.acks, []);
});

test('CA-P12: the signal stops the loop in the pull, during the sync, in the watch and in pauses, without acking', async () => {
  // (1) in the pull: pull throws the signal's reason.
  const a = build();
  a.their.beforePull = () => { a.ac.abort(); };
  await a.run();
  assert.deepEqual(a.their.acks, []);
  assert.deepEqual(a.error, []);

  // (2) during the sync with a notice in hand: no ack and no pause.
  const b = build();
  b.their.publish({ historyId: '1013' });
  let calls = 0;
  b.c.sync = async () => {
    calls += 1;
    if (calls === 2) { b.ac.abort(); return false; }
    return true;
  };
  await b.run();
  assert.equal(calls, 2);
  assert.deepEqual(b.their.acks, []);
  assert.deepEqual(b.clock.waits, []);

  // (3) during the watch on start: no sync.
  const c = build();
  c.mailbox.watchFailure = () => { c.ac.abort(); return new GmailError('permission', 403); };
  await c.run();
  assert.equal(c.e.syncs, 0);
  assert.deepEqual(c.error, []);

  // (4) during a pause: wait throws the signal's reason and nothing more is pulled.
  const d = build();
  d.clock.onWait = () => { d.ac.abort(); };
  await d.run();
  assert.deepEqual(d.noOutput().filter((l) => l === 'pull'), ['pull']);
  assert.deepEqual(d.their.acks, []);
  assert.deepEqual(d.error, []);
});

test('CA-P5 and CA-P12: if the signal aborts during a sync that returns true, the notice in hand is not acked', async () => {
  const t = build();
  t.their.publish({ historyId: '1013' });
  let calls = 0;
  t.c.sync = async () => {
    calls += 1;
    if (calls === 2) { t.ac.abort(); return true; }
    return true;
  };
  await t.run();
  assert.equal(calls, 2);
  assert.deepEqual(t.their.acks, []);
  assert.deepEqual(t.error, []);
  assert.deepEqual(t.clock.waits, []);
});

test('CA-P12: if the signal arrives during the ack, which throws its reason, the loop returns without throwing or reporting', async () => {
  const t = build();
  t.their.publish({ historyId: '1013' });
  t.their.ack = async () => {
    t.ac.abort();
    throw t.ac.signal.reason;
  };
  await t.run();
  assert.deepEqual(t.error, []);
});

test('CA-P3: a foreign error in a renewal is reported only by its name, without its message', async () => {
  const t = build(60_000);
  t.clock.onWait = (n) => {
    if (n === 1) {
      t.clock.advance(24 * HOUR);
      t.mailbox.watchFailure = () => new Error('sofia.paz@empresa.test');
    } else if (n === 2) {
      t.ac.abort();
    }
  };
  await t.run();
  assert.deepEqual(t.error, ['Unexpected error: Error; retrying in 60 s']);
  assert.ok(!t.error.join('\n').includes('sofia.paz'));
});
