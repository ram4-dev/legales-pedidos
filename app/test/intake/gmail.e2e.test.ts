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

// E2E: los 12 correos de la demo servidos por un Gmail falso dan lo mismo que leídos de disco (CA-G27, D13).

const diskEmails = async () => (await readInbox(DEMO)).messages.filter((m) => m.channel === 'email');

test('CA-G27: cada correo de la demo servido como raw da el mismo MensajeEntrante que leerBandeja, con y sin padding', async () => {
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

test('CA-G27: los 12 correos en orden alfabético o inverso y en páginas de 1, 5 o 100 dan el mismo resultado que procesarBandeja y releer da 0 entradas', async () => {
  const reference = processInbox(await diskEmails());
  assert.equal(reference.requests.length, 9);
  for (const position of ['alphabetical', 'inverse'] as const) {
    for (const byPage of [1, 5, 100]) {
      const testCase = `${position}, páginas de ${byPage}`;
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
