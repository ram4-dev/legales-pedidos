import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEMO } from './test-paths.ts';
import { DatabaseSync } from 'node:sqlite';
import { readInbox } from '../../src/intake/inbox.ts';
import { processInbox } from '../../src/intake/intake.ts';
import { openStore } from '../../src/intake/store.ts';
import type { Store } from '../../src/intake/store.ts';
import type { IncomingMessage } from '../../src/intake/types.ts';

const { messages, errors } = await readInbox(DEMO);
const demoPosition = (ms: IncomingMessage[]) => [...ms].sort((a, b) =>
  a.receivedAt !== b.receivedAt ? (a.receivedAt < b.receivedAt ? -1 : 1) : a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0);
const sorted = demoPosition(messages);
const expected = JSON.stringify(processInbox(messages));

const tmp = mkdtempSync(join(tmpdir(), 'store-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const fresh = () => join(tmp, `demo-${(n += 1)}.sqlite`);

const TABLES = ['messages', 'message_words', 'requests', 'request_attachments', 'merges', 'possible_duplicates', 'referrals', 'events', 'read_errors', 'cursors'];
function dump(path: string): string {
  const db = new DatabaseSync(path);
  try {
    return JSON.stringify(TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  } finally {
    db.close();
  }
}

function withStore<T>(path: string, f: (s: Store) => T): T {
  const s = openStore(path);
  try {
    return f(s);
  } finally {
    s.close();
  }
}

test('CA-S6: the demo in one batch gives the same IntakeResult as processInbox, 19 processed and the c08 error', () => {
  withStore(fresh(), (s) => {
    const r = s.processNew({ messages, errors });
    assert.equal(JSON.stringify(s.readResult()), expected);
    const processed = r.filter((x) => x.kind === 'processed');
    assert.equal(processed.length, 19);
    assert.deepEqual(processed.map((x) => x.sourceId), sorted.map((m) => m.sourceId));
    const requestsOf = processInbox(messages).requests;
    for (const x of processed) {
      const owner = requestsOf.find((p) => p.messages.includes(x.sourceId));
      assert.equal(x.requestId, owner?.id, x.sourceId);
    }
    assert.deepEqual(s.readReadErrors(), [{ file: 'chat/c08.json', reason: 'unknown_author' }]);
    assert.equal(r.length, 20);
    assert.deepEqual(r.at(-1), { kind: 'error', file: 'chat/c08.json', reason: 'unknown_author' });
  });
});

test('CA-S7: reprocessing the demo gives 19 already_processed, the same result and a single error row; [...demo, ...demo] gives 19 processed', () => {
  withStore(fresh(), (s) => {
    s.processNew({ messages, errors });
    const r = s.processNew({ messages, errors });
    assert.equal(r.filter((x) => x.kind === 'already_processed').length, 19);
    assert.equal(r.filter((x) => x.kind === 'processed').length, 0);
    assert.equal(JSON.stringify(s.readResult()), expected);
    assert.equal(s.readReadErrors().length, 1);
  });
  withStore(fresh(), (s) => {
    const r = s.processNew({ messages: [...messages, ...messages], errors });
    assert.equal(r.filter((x) => x.kind === 'processed').length, 19);
    assert.equal(r.filter((x) => x.kind === 'already_processed').length, 19);
    assert.equal(JSON.stringify(s.readResult()), expected);
  });
});

test('CA-S10: the sorted demo split at k = 0…19, and in three batches with reopening, gives the same result', () => {
  for (let k = 0; k <= 19; k++) {
    withStore(fresh(), (s) => {
      s.processNew({ messages: sorted.slice(0, k), errors });
      s.processNew({ messages: sorted.slice(k), errors });
      assert.equal(JSON.stringify(s.readResult()), expected, `k = ${k}`);
    });
  }
  const path = fresh();
  for (const [from, until] of [[0, 6], [6, 13], [13, 19]] as const) {
    withStore(path, (s) => { s.processNew({ messages: sorted.slice(from, until), errors }); });
  }
  withStore(path, (s) => {
    assert.equal(JSON.stringify(s.readResult()), expected);
    assert.equal(s.readReadErrors().length, 1);
  });
});

test('CA-S11: the demo in readInbox order cut at k = 12 gives 12 requests (m06 arrives before chat:c04)', () => {
  const first = withStore(fresh(), (s) => {
    s.processNew({ messages: messages.slice(0, 12) });
    return s.readResult().requests.map((p) => [p.id, p.messages[0]]);
  });
  assert.ok(first.length > 0);
  withStore(fresh(), (s) => {
    s.processNew({ messages: messages.slice(0, 12) });
    s.processNew({ messages: messages.slice(12) });
    const requests = s.readResult().requests;
    assert.equal(requests.length, 12);
    assert.deepEqual(requests.slice(0, first.length).map((p) => [p.id, p.messages[0]]), first);
  });
});

test('CA-S14: a failure halfway through the write leaves the 10 tables identical, the previous cursor and the store usable', () => {
  const path = fresh();
  withStore(path, (s) => {
    s.processNew({ messages: sorted.slice(0, 5), cursors: { demo: 'a' } });
    const other = new DatabaseSync(path);
    other.exec(`CREATE TRIGGER failure BEFORE INSERT ON events WHEN (SELECT count(*) FROM events) >= 10 BEGIN SELECT RAISE(ABORT, 'failure'); END;`);
    other.close();
    const before = dump(path);
    const rest = { messages: sorted.slice(5), errors, cursors: { demo: 'b' } };
    assert.throws(() => s.processNew(rest));
    assert.equal(dump(path), before);
    assert.equal(s.readCursor('demo'), 'a');
    const drop = new DatabaseSync(path);
    drop.exec('DROP TRIGGER failure');
    drop.close();
    s.processNew(rest);
    assert.equal(JSON.stringify(s.readResult()), expected);
    assert.equal(s.readCursor('demo'), 'b');
  });
});
