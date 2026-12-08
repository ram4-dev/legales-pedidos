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

// Crea una bandeja temporal nueva; las claves son rutas relativas a ella.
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
    assert.ok(e instanceof InvalidInbox, 'debe lanzar BandejaInvalida');
    return e.message;
  }
  return assert.fail('no lanzó');
}

test('ruta inexistente lanza BandejaInvalida con la ruta', async () => {
  const path = join(root, 'no-exists');
  assert.ok((await errorMessage(readInbox(path))).includes(path));
});

test('una ruta que es un archivo lanza BandejaInvalida con la ruta', async () => {
  const path = await inbox({ 'file.txt': 'x' });
  const file = join(path, 'file.txt');
  assert.ok((await errorMessage(readInbox(file))).includes(file));
});

test('sin directorio.json lanza BandejaInvalida con la ruta', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML }, false);
  assert.ok((await errorMessage(readInbox(path))).includes(path));
});

test('directorio.json que no es JSON, no es objeto o tiene un valor sin @ es inválido', async () => {
  for (const content of ['{ roto', '[]', 'null', '{"U01":"no-at"}', '{"U01":5}']) {
    const path = await inbox({ 'directory.json': content }, false);
    assert.ok((await errorMessage(readInbox(path))).includes(path), content);
  }
});

test('sin correo/ ni chat/ da 0 mensajes y 0 errores', async () => {
  const path = await inbox({});
  assert.deepEqual(await readInbox(path), { messages: [], errors: [], expected: null });
});

test('un archivo con error no frena el resto y registra el archivo relativo', async () => {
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

test('lee chat con el directorio en minúsculas y usa eml:<archivo> sin Message-ID', async () => {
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

test('ignora otros archivos y ordena alfabéticamente, correo primero', async () => {
  const path = await inbox({
    'email/b.eml': VALID_EML.replace('m01@', 'b@'),
    'email/a.eml': VALID_EML.replace('m01@', 'a@'),
    'email/notes.txt': 'no es un correo',
    'email/C.EML': VALID_EML,
    'chat/z.json': chat('U01', 'z'),
    'chat/y.json': chat('U01', 'y'),
    'chat/draft.json.bak': '{ roto',
    'loose.eml': VALID_EML,
  });
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => m.sourceId), ['a@empresa.test', 'b@empresa.test', 'chat:y', 'chat:z']);
});

test('devuelve esperado.json si existe y null si no', async () => {
  const expected = { requests: [], possibleDuplicates: [], readErrors: [{ file: 'email/m02.eml', reason: 'no_sender' }] };
  const withIt = await inbox({ 'expected.json': JSON.stringify(expected) });
  assert.deepEqual((await readInbox(withIt)).expected, expected);
  const without = await inbox({});
  assert.equal((await readInbox(without)).expected, null);
});

test('esperado.json ilegible lanza BandejaInvalida nombrando el archivo', async () => {
  for (const content of ['{ roto', '[]', '{"requests":[]}', '{"requests":{},"possibleDuplicates":[],"readErrors":[]}']) {
    const path = await inbox({ 'expected.json': content });
    const message = await errorMessage(readInbox(path));
    assert.ok(message.includes('expected.json') && message.includes(path), content);
  }
});

test('no sigue enlaces simbólicos a archivos: se ignoran sin leer ni dar error', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  const outside = await inbox({ 'outside.eml': VALID_EML.replace('m01@', 'fuera@') }, false);
  await symlink(join(outside, 'outside.eml'), join(path, 'email', 'link.eml'));
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => m.sourceId), ['m01@empresa.test']);
});

test('un enlace roto en correo/ se ignora', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  await symlink(join(path, 'not-exists.eml'), join(path, 'email', 'broken.eml'));
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.equal(messages.length, 1);
});

test('una carpeta llamada x.eml dentro de correo/ se ignora', async () => {
  const path = await inbox({ 'email/m01.eml': VALID_EML });
  await mkdir(join(path, 'email', 'x.eml'));
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.equal(messages.length, 1);
});

test('correo o chat que existe pero no es carpeta lanza BandejaInvalida con la ruta', async () => {
  for (const folder of ['email', 'chat']) {
    const path = await inbox({ [folder]: 'soy un archivo' });
    assert.ok((await errorMessage(readInbox(path))).includes(path), folder);
  }
});

test('una excepción de fs que no es ErrorDeLectura se relanza', { skip: process.getuid?.() === 0 }, async () => {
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

test('un autor __proto__ del directorio se conserva y traduce', async () => {
  const path = await inbox({
    'directory.json': '{"__proto__":"Proto@Empresa.test"}',
    'chat/c01.json': chat('__proto__'),
  });
  const { messages, errors } = await readInbox(path);
  assert.deepEqual(errors, []);
  assert.deepEqual(messages.map((m) => m.sender), ['proto@empresa.test']);
});
