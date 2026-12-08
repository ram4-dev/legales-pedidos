import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eml } from './helpers.ts';
import { FakeMailbox, email, demo, broken } from './fake-mailbox.ts';
import { openStore } from '../../src/intake/store.ts';
import type { Store, Batch } from '../../src/intake/store.ts';
import { SOURCE, ImportWithCursor, sync } from '../../src/intake/sources/gmail.ts';
import type { Destination } from '../../src/intake/sources/gmail.ts';

async function withStore(fn: (store: Store) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  const store = openStore(join(tmp, 'b.sqlite'));
  try {
    await fn(store);
  } finally {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

function spy(store: Store): { destination: Destination; batches: Batch[] } {
  const batches: Batch[] = [];
  return {
    batches,
    destination: { readCursor: (f) => store.readCursor(f), processNew: (t) => { batches.push(t); return store.processNew(t); } },
  };
}

const kinds = (entries: { kind: string }[], kind: string) => entries.filter((e) => e.kind === kind).length;

test('CA-G9: the first run with no cursor saves the current historyId and reads no messages', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    mailbox.add('a', email('a'));
    mailbox.add('b', email('b', '10:05'));
    const inf = await sync(mailbox, store);
    assert.equal(store.readCursor(SOURCE), '1002');
    assert.deepEqual(mailbox.calls.filter((l) => l.startsWith('get ')), []);
    assert.deepEqual(inf, { mode: 'initial', since: null, until: '1002', omitted: 0, hasMore: false, entries: [] });
    assert.equal(store.readResult().requests.length, 0);
  });
});

test('CA-G10: with a cursor it walks all pages and saves messages and cursor in a single batch', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    mailbox.byPage = 2;
    mailbox.add('a', email('a', '10:00'));
    mailbox.add('b', email('b', '10:05', 'martin.ruiz@empresa.test'));
    mailbox.add('c', email('c', '10:10', 'sofia.paz@empresa.test'));
    mailbox.calls.length = 0;
    const { destination, batches } = spy(store);
    const inf = await sync(mailbox, destination);
    assert.deepEqual(mailbox.calls.filter((l) => l.startsWith('history ')), ['history 1000 -', 'history 1000 2']);
    assert.equal(batches.length, 1);
    assert.equal(batches[0]?.messages.length, 3);
    assert.deepEqual(batches[0]?.cursors, { [SOURCE]: '1003' });
    assert.equal(store.readCursor(SOURCE), '1003');
    assert.equal(inf.mode, 'incremental');
    assert.equal(inf.since, '1000');
    assert.equal(inf.until, '1003');
    assert.equal(kinds(inf.entries, 'processed'), 3);
    assert.equal(inf.entries.length, 3);
  });
});

test('CA-G10: with nothing new it does not write; if only the historyId moved it saves the cursor', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    mailbox.add('a', email('a'));
    await sync(mailbox, store);

    const still = spy(store);
    const nothing = await sync(mailbox, still.destination);
    assert.equal(still.batches.length, 0);
    assert.equal(nothing.since, nothing.until);
    assert.equal(nothing.until, '1001');
    assert.deepEqual(nothing.entries, []);
    assert.equal(nothing.omitted, 0);

    mailbox.add('env', email('env'), ['SENT']);
    const advances = spy(store);
    const onlyCursor = await sync(mailbox, advances.destination);
    assert.equal(advances.batches.length, 1);
    assert.deepEqual(advances.batches[0]?.messages, []);
    assert.deepEqual(advances.batches[0]?.cursors, { [SOURCE]: '1002' });
    assert.equal(store.readCursor(SOURCE), '1002');
    assert.equal(onlyCursor.omitted, 1);
    assert.deepEqual(onlyCursor.entries, []);
  });
});

test('CA-G11: only INBOX messages are read; sent, spam, trash and deleted count as skipped and a repeated id is fetched once', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    mailbox.add('env', email('env', '10:00'), ['SENT']);
    mailbox.add('spam', email('spam', '10:01'), ['SPAM']);
    mailbox.add('trash', email('trash', '10:02'), ['TRASH']);
    mailbox.add('deleted', email('deleted', '10:03'));
    mailbox.remove('deleted');
    mailbox.add('ok', email('ok', '10:04'), ['UNREAD']);
    mailbox.label('ok', ['INBOX', 'UNREAD']);
    mailbox.calls.length = 0;
    const inf = await sync(mailbox, store);
    assert.equal(inf.omitted, 4);
    assert.equal(kinds(inf.entries, 'processed'), 1);
    assert.equal(inf.entries.length, 1);
    assert.deepEqual(inf.entries[0], { kind: 'processed', sourceId: 'ok@empresa.test', requestId: 'P-0001' });
    assert.equal(mailbox.calls.filter((l) => l === 'get ok').length, 1);
    assert.deepEqual(store.readReadErrors(), []);
  });
});

test('CA-G12: with an expired historyId it resyncs the 500 most recent with the historyId taken before listing', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    for (const c of demo()) mailbox.add(c.id, c.content);
    const previous = await sync(mailbox, store);
    assert.equal(kinds(previous.entries, 'processed'), 12);

    mailbox.add('fresh', email('fresh', '18:00', 'tomas.rios@empresa.test'));
    mailbox.add('broken', broken);
    mailbox.minValid = 99999;
    mailbox.calls.length = 0;
    const inf = await sync(mailbox, store);
    assert.equal(inf.mode, 'resync');
    assert.equal(inf.since, '1012');
    assert.equal(kinds(inf.entries, 'already_processed'), 12);
    assert.equal(kinds(inf.entries, 'processed'), 1);
    assert.equal(kinds(inf.entries, 'error'), 1);
    assert.equal(inf.hasMore, false);
    const profile = mailbox.calls.indexOf('profile');
    const list = mailbox.calls.indexOf('list 500');
    assert.ok(profile >= 0 && list > profile, `call order: ${mailbox.calls.join(', ')}`);
    assert.equal(inf.until, '1014');
    assert.equal(store.readCursor(SOURCE), '1014');
  });
});

test('CA-G13: --import with no cursor reads the n most recent and reports the limit; with a cursor it throws ImportWithCursor without calling Gmail', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    mailbox.add('a', email('a', '10:00'));
    mailbox.add('b', email('b', '10:05', 'martin.ruiz@empresa.test'));
    mailbox.add('c', email('c', '10:10', 'sofia.paz@empresa.test'));
    const inf = await sync(mailbox, store, { import: 2 });
    assert.equal(inf.mode, 'import');
    assert.equal(inf.since, null);
    assert.equal(inf.hasMore, true);
    assert.deepEqual(mailbox.calls, ['profile', 'list 2', 'get c', 'get b']);
    assert.deepEqual(inf.entries.map((e) => e.kind === 'processed' && e.sourceId).sort(), ['b@empresa.test', 'c@empresa.test']);
    assert.equal(inf.until, '1003');
    assert.equal(store.readCursor(SOURCE), '1003');

    mailbox.calls.length = 0;
    await assert.rejects(sync(mailbox, store, { import: 2 }), ImportWithCursor);
    assert.deepEqual(mailbox.calls, []);
    assert.equal(store.readCursor(SOURCE), '1003');
  });
});

test('CA-G14: an unreadable mail becomes error gmail:<id> and the cursor moves; without Message-ID the sourceId is eml:gmail:<id>', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    mailbox.add('broken', broken);
    const inf = await sync(mailbox, store);
    assert.deepEqual(store.readReadErrors(), [{ file: 'gmail:broken', reason: 'no_sender' }]);
    assert.deepEqual(inf.entries, [{ kind: 'error', file: 'gmail:broken', reason: 'no_sender' }]);
    assert.equal(store.readCursor(SOURCE), '1001');

    mailbox.add('sinid', eml(['From: laura.gomez@empresa.test', 'To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 12:00:00 +0000', 'Subject: Consulta de prueba'],
      'Consulta sobre un contrato de prueba.'));
    const noId = await sync(mailbox, store);
    assert.equal(noId.entries.length, 1);
    assert.equal(noId.entries[0]?.kind === 'processed' && noId.entries[0].sourceId, 'eml:gmail:sinid');

    let withPadding = email('pad', '13:00', 'martin.ruiz@empresa.test');
    while (Buffer.byteLength(withPadding) % 3 === 0) withPadding += ' ';
    mailbox.add('pad', withPadding, ['INBOX'], { padding: true });
    assert.ok((await mailbox.rawMessage('pad'))?.raw.endsWith('='));
    const pad = await sync(mailbox, store);
    assert.deepEqual(pad.entries.map((e) => e.kind === 'processed' && e.sourceId), ['pad@empresa.test']);
  });
});

test('CA-G15: a mail that shows up again gives already_processed and does not change the result', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    mailbox.add('a', email('a'));
    await sync(mailbox, store);
    const before = JSON.stringify(store.readResult());
    mailbox.label('a', ['INBOX']);
    const inf = await sync(mailbox, store);
    assert.deepEqual(inf.entries, [{ kind: 'already_processed', sourceId: 'a@empresa.test' }]);
    assert.equal(JSON.stringify(store.readResult()), before);
    assert.equal(store.readCursor(SOURCE), '1002');
  });
});

test('CA-G16: a failure halfway through the batch saves nothing and does not move the cursor, and the next run saves everything', async () => {
  await withStore(async (store) => {
    const mailbox = new FakeMailbox();
    await sync(mailbox, store);
    const emails = demo();
    for (const c of emails) mailbox.add(c.id, c.content);
    mailbox.failIn = emails[6]?.id ?? null;
    const errors = JSON.stringify(store.readReadErrors());
    await assert.rejects(sync(mailbox, store), /test failure/);
    assert.equal(store.readCursor(SOURCE), '1000');
    assert.equal(store.readResult().requests.length, 0);
    assert.equal(JSON.stringify(store.readReadErrors()), errors);

    mailbox.failIn = null;
    const inf = await sync(mailbox, store);
    assert.equal(kinds(inf.entries, 'processed'), 12);
    assert.equal(store.readCursor(SOURCE), '1012');
    assert.ok(store.readResult().requests.length > 0);
  });
});
