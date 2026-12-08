import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readChat } from '../../../src/intake/readers/chat.ts';
import { ReadFailure } from '../../../src/intake/readers/email.ts';
import type { Directory } from '../../../src/intake/types.ts';

const DIRECTORY: Directory = { U01: 'laura.gomez@empresa.test' };
const CONTENT = 'contenido ficticio';

function chat(partial: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: 'c06',
    author: 'U01',
    date: '2026-11-16T10:30:00-03:00',
    text: 'Va el NDA con Acme',
    ...partial,
  });
}

function reasonOf(json: string, directory: Directory = DIRECTORY): string {
  try {
    readChat('c.json', json, directory);
  } catch (e) {
    assert.ok(e instanceof ReadFailure, 'must throw ReadFailure');
    return e.reason;
  }
  return assert.fail('did not throw');
}

test('reads id, thread, date and attachments with hash', () => {
  const b64 = Buffer.from(CONTENT).toString('base64');
  const m = readChat('c06.json', chat({
    thread: 'c05',
    channel: 'chat',
    attachments: [{ name: '../nda.pdf', mimeType: 'application/pdf', contentBase64: b64 }],
  }), DIRECTORY);
  assert.deepEqual(m, {
    channel: 'chat',
    sourceId: 'chat:c06',
    sourceThread: ['chat:c05'],
    sender: 'laura.gomez@empresa.test',
    receivedAt: '2026-11-16T13:30:00.000Z',
    body: 'Va el NDA con Acme',
    attachments: [{
      name: 'nda.pdf',
      mimeType: 'application/pdf',
      sha256: createHash('sha256').update(CONTENT).digest('hex'),
      bytes: CONTENT.length,
    }],
  });
  assert.equal('subject' in m, false);
});

test('no thread and no attachments gives []', () => {
  for (const extra of [{}, { thread: null }, { thread: '' }]) {
    const m = readChat('c.json', chat(extra), DIRECTORY);
    assert.deepEqual(m.sourceThread, []);
    assert.deepEqual(m.attachments, []);
  }
});

test('empty text is valid', () => {
  assert.equal(readChat('c.json', chat({ text: '' }), DIRECTORY).body, '');
});

test('maps the author through the directory and stores the email in lowercase', () => {
  assert.equal(readChat('c.json', chat(), DIRECTORY).sender, 'laura.gomez@empresa.test');
  assert.equal(readChat('c.json', chat(), { U01: 'Laura.Gomez@Empresa.TEST' }).sender, 'laura.gomez@empresa.test');
});

test('an author missing from the directory throws unknown_author', () => {
  assert.equal(reasonOf(chat({ author: 'U99' })), 'unknown_author');
  assert.equal(reasonOf(chat({ author: 'constructor' })), 'unknown_author');
  assert.equal(reasonOf(chat({ author: '__proto__' })), 'unknown_author');
});

test('broken JSON or JSON that is not an object throws invalid_json', () => {
  assert.equal(reasonOf('{ no es json'), 'invalid_json');
  assert.equal(reasonOf('[]'), 'invalid_json');
  assert.equal(reasonOf('null'), 'invalid_json');
  assert.equal(reasonOf('"text"'), 'invalid_json');
});

test('required fields that are absent or of the wrong type throw missing_field', () => {
  for (const key of ['id', 'author', 'date', 'text']) {
    const data = JSON.parse(chat()) as Record<string, unknown>;
    delete data[key];
    assert.equal(reasonOf(JSON.stringify(data)), 'missing_field', `without ${key}`);
  }
  assert.equal(reasonOf(chat({ id: '' })), 'missing_field');
  assert.equal(reasonOf(chat({ id: 7 })), 'missing_field');
  assert.equal(reasonOf(chat({ text: 5 })), 'missing_field');
  assert.equal(reasonOf(chat({ date: 'no es fecha' })), 'missing_field');
  assert.equal(reasonOf(chat({ date: 1763300000000 })), 'missing_field');
});

test('thread or attachments of the wrong type throw missing_field', () => {
  assert.equal(reasonOf(chat({ thread: 5 })), 'missing_field');
  assert.equal(reasonOf(chat({ attachments: 'x' })), 'missing_field');
  assert.equal(reasonOf(chat({ attachments: [{ contentBase64: 'AA==' }] })), 'missing_field');
  assert.equal(reasonOf(chat({ attachments: [{ name: 'a.pdf' }] })), 'missing_field');
  assert.equal(reasonOf(chat({ attachments: [null] })), 'missing_field');
});

test('a missing field is reported before an unknown author', () => {
  assert.equal(reasonOf(chat({ author: 'U99', date: undefined })), 'missing_field');
});

test('an attachment without mimeType uses application/octet-stream', () => {
  const m = readChat('c.json', chat({ attachments: [{ name: 'a.bin', contentBase64: 'AAEC' }] }), DIRECTORY);
  assert.equal(m.attachments[0]?.mimeType, 'application/octet-stream');
  assert.equal(m.attachments[0]?.bytes, 3);
});

test('the error message does not include file content', () => {
  try {
    readChat('c.json', chat({ text: 'secret-fictitious', author: 'U99' }), DIRECTORY);
    assert.fail('did not throw');
  } catch (e) {
    assert.ok(e instanceof ReadFailure);
    assert.equal(e.message, 'unknown_author');
  }
});
