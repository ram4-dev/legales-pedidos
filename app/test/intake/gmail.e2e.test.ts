import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEMO } from './test-paths.ts';
import { FakeMailbox, demo } from './fake-mailbox.ts';
import { readInbox } from '../../src/intake/inbox.ts';
import { processInbox } from '../../src/intake/intake.ts';
import { openStore } from '../../src/intake/store.ts';
import type { Batch } from '../../src/intake/store.ts';
import { SOURCE, sync } from '../../src/intake/sources/gmail.ts';

// E2E: the 12 demo emails served by a fake Gmail give the same as read from disk (CA-G27, D13).

const diskEmails = async () => (await readInbox(DEMO)).messages.filter((m) => m.channel === 'email');

test('CA-G27: each demo email served as raw gives the same IncomingMessage as readInbox, with and without padding', async () => {
  const expected = await diskEmails();
  assert.equal(expected.length, 12);
  for (const padding of [false, true]) {
    const mailbox = new FakeMailbox();
    for (const c of demo()) mailbox.add(c.id, c.content, ['INBOX'], { padding });
    let captured: Batch | undefined;
    await sync(mailbox, { readCursor: () => '1000', processNew: (t) => { captured = t; return []; } });
    assert.ok(captured, `padding ${padding}`);
    assert.deepEqual(captured.messages, expected, `padding ${padding}`);
    assert.deepEqual(captured.errors, [], `padding ${padding}`);
    assert.deepEqual(captured.cursors, { [SOURCE]: '1012' }, `padding ${padding}`);
  }
});

test('CA-G27: the 12 emails in alphabetical or reverse order and in pages of 1, 5 or 100 give the same result as processInbox, and reading again gives 0 entries', async () => {
  const reference = processInbox(await diskEmails());
  assert.equal(reference.requests.length, 9);
  for (const position of ['alphabetical', 'inverse'] as const) {
    for (const byPage of [1, 5, 100]) {
      const testCase = `${position}, pages of ${byPage}`;
      const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
      const store = openStore(join(tmp, 'b.sqlite'));
      try {
        const mailbox = new FakeMailbox();
        assert.equal((await sync(mailbox, store)).mode, 'initial', testCase);
        const emails = demo();
        for (const c of position === 'inverse' ? emails.reverse() : emails) mailbox.add(c.id, c.content);
        mailbox.byPage = byPage;

        const inf = await sync(mailbox, store);
        assert.equal(inf.entries.length, 12, testCase);
        assert.ok(inf.entries.every((e) => e.kind === 'processed'), testCase);
        const result = store.readResult();
        assert.equal(result.requests.length, 9, testCase);
        assert.equal(JSON.stringify(result), JSON.stringify(reference), testCase);
        const cursor = store.readCursor(SOURCE);
        assert.equal(cursor, '1012', testCase);

        const other = await sync(mailbox, store);
        assert.deepEqual(other.entries, [], testCase);
        assert.equal(store.readCursor(SOURCE), cursor, testCase);
      } finally {
        store.close();
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }
});
