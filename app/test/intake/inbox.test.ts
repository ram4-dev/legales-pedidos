import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InvalidInbox, readInbox } from '../../src/intake/inbox.ts';

let root = '';
let counter = 0;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'inbox-test-'));
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

const DIRECTORY = { U01: 'Laura.Gomez@Empresa.TEST' };

const VALID_EML = [
  'From: Laura Gomez <laura.gomez@empresa.test>',
  'Date: Mon, 16 Nov 2026 10:00:00 -0300',
  'Message-ID: <m01@empresa.test>',
  'Subject: NDA',
  'Content-Type: text/plain',
  '',
  'Hola',
  '',
].join('\r\n');

const EML_NO_FROM = VALID_EML.replace(/^From:.*\r\n/, '');

function chat(author: string, id = 'c01'): string {
  return JSON.stringify({ id, author, date: '2026-11-16T10:30:00Z', text: 'Hola' });
}

type Files = Record<string, string>;

// Creates a new temp inbox; the keys are paths relative to it.
async function inbox(files: Files, withDirectory = true): Promise<string> {
  counter += 1;
  const path = join(root, `b${counter}`);
  await mkdir(path);
  const all: Files = withDirectory ? { 'directory.json': JSON.stringify(DIRECTORY), ...files } : files;
  for (const [relative, content] of Object.entries(all)) {
    await mkdir(join(path, relative, '..'), { recursive: true });
    await writeFile(join(path, relative), content);
  }
  return path;
}

async function errorMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    assert.ok(e instanceof InvalidInbox, 'must throw InvalidInbox');
    return e.message;
  }
  return assert.fail('did not throw');
}

test('a nonexistent path throws InvalidInbox with the path', async () => {
  const path = join(root, 'no-exists');
  assert.ok((await errorMessage(readInbox(path))).includes(path));
});

test('a path that is a file throws InvalidInbox with the path', async () => {
  const path = await inbox({ 'file.txt': 'x' });
  const file = join(path, 'file.txt');
  assert.ok((await errorMessage(readInbox(file))).includes(file));
});

test('without directory.json it throws InvalidInbox with the path', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML }, false);
  assert.ok((await errorMessage(readInbox(path))).includes(path));
});

test('a directory.json that is not JSON, not an object or has a value without @ is invalid', async () => {
  for (const content of ['{ broken', '[]', 'null', '{"U01":"no-at"}', '{"U01":5}']) {
    const path = await inbox({ 'directory.json': content }, false);
    assert.ok((await errorMessage(readInbox(path))).includes(path), content);
  }
});

test('without email/ or chat/ it gives 0 messages and 0 errors', async () => {
  const path = await inbox({});
  assert.deepEqual(await readInbox(path), { messages: [], errors: [], expected: null });
});

test('a file with an error does not stop the rest and records the relative file', async () => {
  const path = await inbox({
    'email/m01.eml': VALID_EML,
    'email/m02.eml': EML_NO_FROM,
    'chat/c01.json': chat('U99'),
  });
  const { messages, errors } = await readInbox(path);
  assert.equal(messages.length, 1);
  assert.equal(messages[0]?.sourceId, 'm01@empresa.test');
  assert.deepEqual(errors, [
    { file: 'email/m02.eml', reason: 'no_sender' },
    { file: 'chat/c01.json', reason: 'unknown_author' },
  ]);
});

test('reads chat with the directory in lowercase and uses eml:<file> without Message-ID', async () => {
  const path = await inbox({
    'email/m05.eml': VALID_EML.replace(/^Message-ID:.*\r\n/m, ''),
    'chat/c01.json': chat('U01'),
  });
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => [m.sourceId, m.sender]), [
    ['eml:m05.eml', 'laura.gomez@empresa.test'],
    ['chat:c01', 'laura.gomez@empresa.test'],
  ]);
});

test('ignores other files and sorts alphabetically, email first', async () => {
  const path = await inbox({
    'email/b.eml': VALID_EML.replace('m01@', 'b@'),
    'email/a.eml': VALID_EML.replace('m01@', 'a@'),
    'email/notes.txt': 'not an email',
    'email/C.EML': VALID_EML,
    'chat/z.json': chat('U01', 'z'),
    'chat/y.json': chat('U01', 'y'),
    'chat/draft.json.bak': '{ broken',
    'loose.eml': VALID_EML,
  });
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => m.sourceId), ['a@empresa.test', 'b@empresa.test', 'chat:y', 'chat:z']);
});

test('returns expected.json if it exists and null otherwise', async () => {
  const expected = { requests: [], possibleDuplicates: [], readErrors: [{ file: 'email/m02.eml', reason: 'no_sender' }] };
  const withIt = await inbox({ 'expected.json': JSON.stringify(expected) });
  assert.deepEqual((await readInbox(withIt)).expected, expected);
  const without = await inbox({});
  assert.equal((await readInbox(without)).expected, null);
});

test('an unreadable expected.json throws InvalidInbox naming the file', async () => {
  for (const content of ['{ broken', '[]', '{"requests":[]}', '{"requests":{},"possibleDuplicates":[],"readErrors":[]}']) {
    const path = await inbox({ 'expected.json': content });
    const message = await errorMessage(readInbox(path));
    assert.ok(message.includes('expected.json') && message.includes(path), content);
  }
});

test('does not follow symbolic links to files: they are ignored without reading or erroring', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  const outside = await inbox({ 'outside.eml': VALID_EML.replace('m01@', 'outside@') }, false);
  await symlink(join(outside, 'outside.eml'), join(path, 'email', 'link.eml'));
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => m.sourceId), ['m01@empresa.test']);
});

test('a broken link in email/ is ignored', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  await symlink(join(path, 'not-exists.eml'), join(path, 'email', 'broken.eml'));
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.equal(messages.length, 1);
});

test('a folder named x.eml inside email/ is ignored', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  await mkdir(join(path, 'email', 'x.eml'));
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.equal(messages.length, 1);
});

test('email or chat that exists but is not a folder throws InvalidInbox with the path', async () => {
  for (const folder of ['email', 'chat']) {
    const path = await inbox({ [folder]: 'I am a file' });
    assert.ok((await errorMessage(readInbox(path))).includes(path), folder);
  }
});

test('an fs exception that is not a ReadFailure is rethrown', { skip: process.getuid?.() === 0 }, async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  const file = join(path, 'email', 'm01.eml');
  await chmod(file, 0o000);
  try {
    await assert.rejects(readInbox(path), (e: unknown) => {
      assert.ok(e instanceof Error && !(e instanceof InvalidInbox));
      assert.equal((e as NodeJS.ErrnoException).code, 'EACCES');
      return true;
    });
  } finally {
    await chmod(file, 0o644);
  }
});

test('a __proto__ author in the directory is kept and mapped', async () => {
  const path = await inbox({
    'directory.json': '{"__proto__":"Proto@Empresa.test"}',
    'chat/c01.json': chat('__proto__'),
  });
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => m.sender), ['proto@empresa.test']);
});
