import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InvalidInbox, readInbox } from '../../src/intake/inbox.ts';
import { eml } from './helpers.ts';

// E2E de módulo: una bandeja ficticia en disco leída con leerBandeja, de punta a punta (CA-1..CA-8).

let root = '';
let completeInbox = '';

const PDF = Buffer.from('%PDF-1.4 contenido ficticio del NDA\n');
const PDF_SHA = createHash('sha256').update(PDF).digest('hex');
const IMG = Buffer.from('imagen ficticia del chat');
const IMG_SHA = createHash('sha256').update(IMG).digest('hex');

// m01: correo completo con respuesta, hilo con repetidos y adjunto con ruta maliciosa en el nombre.
const M01 = eml(
  [
    'From: "Laura Gómez" <Laura.Gomez@Empresa.TEST>',
    'To: legales@empresa.test',
    'Date: Mon, 16 Nov 2026 10:00:00 -0300',
    'Message-ID: <m01@empresa.test>',
    'In-Reply-To: <m00@empresa.test>',
    'References: <m00@empresa.test> <m-1@empresa.test>',
    'Subject: NDA con Acme',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="frontera"',
  ],
  [
    '--frontera',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Necesito un NDA con Acme.',
    '--frontera',
    'Content-Type: application/pdf; name="borrador.pdf"',
    'Content-Disposition: attachment; filename="../../x/borrador.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    PDF.toString('base64'),
    '--frontera--',
  ].join('\r\n'),
);

// m02: sin Message-ID (usa eml:<archivo>).
const M02 = eml(
  [
    'From: pedro.diaz@empresa.test',
    'Date: Mon, 16 Nov 2026 11:00:00 +0000',
    'Subject: Alta de proveedor',
    'Content-Type: text/plain',
  ],
  'Alta de proveedor Beta.',
);

// m03: sin From; m04: sin Date; m05: Date no parseable.
const M03 = eml(
  ['Date: Mon, 16 Nov 2026 12:00:00 +0000', 'Message-ID: <m03@empresa.test>', 'Content-Type: text/plain'],
  'Sin remitente.',
);
const M04 = eml(
  ['From: ana.ruiz@empresa.test', 'Message-ID: <m04@empresa.test>', 'Content-Type: text/plain'],
  'Sin fecha.',
);
const M05 = eml(
  ['From: ana.ruiz@empresa.test', 'Date: no es una fecha', 'Message-ID: <m05@empresa.test>', 'Content-Type: text/plain'],
  'Fecha inválida.',
);

const DIRECTORY = { U01: 'Laura.Gomez@Empresa.TEST', U02: 'pedro.diaz@empresa.test' };

const CHATS: Record<string, string> = {
  // Válido con hilo y adjunto con nombre malicioso.
  'c01.json': JSON.stringify({
    id: 'c01',
    author: 'U01',
    date: '2026-11-16T14:30:00-03:00',
    text: 'Adjunto la imagen.',
    thread: 'c00',
    attachments: [{ name: '..\\..\\x/captura\u0000.png', mimeType: 'image/png', contentBase64: IMG.toString('base64') }],
  }),
  // Válido sin hilo ni adjuntos.
  'c02.json': JSON.stringify({ id: 'c02', author: 'U02', date: '2026-11-16T15:00:00Z', text: 'Hola' }),
  // Autor fuera del directorio.
  'c03.json': JSON.stringify({ id: 'c03', author: 'U99', date: '2026-11-16T15:00:00Z', text: 'Quién soy' }),
  // JSON roto.
  'c04.json': '{ "id": "c04", ',
  // Falta el texto.
  'c05.json': JSON.stringify({ id: 'c05', author: 'U01', date: '2026-11-16T15:00:00Z' }),
  // Autor con tipo incorrecto.
  'c06.json': JSON.stringify({ id: 'c06', author: 7, date: '2026-11-16T15:00:00Z', text: 'x' }),
};

const EXPECTED = {
  requests: [],
  possibleDuplicates: [],
  readErrors: [
    { file: 'email/m03.eml', reason: 'no_sender' },
    { file: 'email/m04.eml', reason: 'no_date' },
    { file: 'email/m05.eml', reason: 'no_date' },
    { file: 'chat/c03.json', reason: 'unknown_author' },
    { file: 'chat/c04.json', reason: 'invalid_json' },
    { file: 'chat/c05.json', reason: 'missing_field' },
    { file: 'chat/c06.json', reason: 'missing_field' },
  ],
};

async function write(path: string, files: Record<string, string>): Promise<void> {
  for (const [relative, content] of Object.entries(files)) {
    await mkdir(join(path, relative, '..'), { recursive: true });
    await writeFile(join(path, relative), content);
  }
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'inbox-e2e-'));
  completeInbox = join(root, 'complete');
  await write(completeInbox, {
    'directory.json': JSON.stringify(DIRECTORY),
    'expected.json': JSON.stringify(EXPECTED),
    'email/m01.eml': M01,
    'email/m02.eml': M02,
    'email/m03.eml': M03,
    'email/m04.eml': M04,
    'email/m05.eml': M05,
    'email/readme.txt': 'no es un correo',
    ...Object.fromEntries(Object.entries(CHATS).map(([n, c]) => [`chat/${n}`, c])),
    'chat/notes.md': 'no es un chat',
  });
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

test('CA-1: el correo válido sale con remitente, fecha UTC, IDs, hilo, asunto, cuerpo y adjunto con hash', async () => {
  const { messages } = await readInbox(completeInbox);
  const m = messages.find((x) => x.sourceId === 'm01@empresa.test');
  assert.ok(m, 'm01 leído');
  assert.equal(m.channel, 'email');
  assert.equal(m.sender, 'laura.gomez@empresa.test');
  assert.equal(m.receivedAt, '2026-11-16T13:00:00.000Z');
  assert.deepEqual(m.sourceThread, ['m00@empresa.test', 'm-1@empresa.test']);
  assert.equal(m.subject, 'NDA con Acme');
  assert.equal(m.body.trim(), 'Necesito un NDA con Acme.');
  assert.deepEqual(m.attachments, [
    { name: 'borrador.pdf', mimeType: 'application/pdf', bytes: PDF.length, sha256: PDF_SHA },
  ]);
  assert.ok(!JSON.stringify(m).includes(PDF.toString('base64')), 'el contenido del adjunto no viaja');
});

test('CA-2: sin From, sin Date y Date inválida dan error; sin Message-ID usa eml:<archivo>', async () => {
  const { messages, errors } = await readInbox(completeInbox);
  const emails = errors.filter((e) => e.file.startsWith('email/'));
  assert.deepEqual(emails, [
    { file: 'email/m03.eml', reason: 'no_sender' },
    { file: 'email/m04.eml', reason: 'no_date' },
    { file: 'email/m05.eml', reason: 'no_date' },
  ]);
  const m02 = messages.find((x) => x.sourceId === 'eml:m02.eml');
  assert.ok(m02, 'm02 se lee con ID derivado del archivo');
  assert.equal(m02.sender, 'pedro.diaz@empresa.test');
  assert.equal(m02.receivedAt, '2026-11-16T11:00:00.000Z');
  assert.deepEqual(m02.sourceThread, []);
});

test('CA-3: el chat válido sale con chat:<id>, hilo, texto y hash del base64 decodificado', async () => {
  const { messages } = await readInbox(completeInbox);
  const c01 = messages.find((x) => x.sourceId === 'chat:c01');
  assert.ok(c01, 'c01 leído');
  assert.equal(c01.channel, 'chat');
  assert.deepEqual(c01.sourceThread, ['chat:c00']);
  assert.equal(c01.body, 'Adjunto la imagen.');
  assert.equal(c01.receivedAt, '2026-11-16T17:30:00.000Z');
  assert.ok(!('subject' in c01), 'el chat no trae asunto');
  assert.deepEqual(c01.attachments, [{ name: 'captura.png', mimeType: 'image/png', bytes: IMG.length, sha256: IMG_SHA }]);

  const c02 = messages.find((x) => x.sourceId === 'chat:c02');
  assert.ok(c02, 'c02 leído');
  assert.deepEqual(c02.sourceThread, []);
  assert.deepEqual(c02.attachments, []);
});

test('CA-4: el autor del chat se traduce con directorio.json, en minúsculas', async () => {
  const { messages } = await readInbox(completeInbox);
  const senders = Object.fromEntries(messages.filter((m) => m.channel === 'chat').map((m) => [m.sourceId, m.sender]));
  assert.deepEqual(senders, { 'chat:c01': 'laura.gomez@empresa.test', 'chat:c02': 'pedro.diaz@empresa.test' });
});

test('CA-5: autor desconocido, JSON roto y campos faltantes o mal tipados dan su motivo', async () => {
  const { errors } = await readInbox(completeInbox);
  assert.deepEqual(
    errors.filter((e) => e.file.startsWith('chat/')),
    [
      { file: 'chat/c03.json', reason: 'unknown_author' },
      { file: 'chat/c04.json', reason: 'invalid_json' },
      { file: 'chat/c05.json', reason: 'missing_field' },
      { file: 'chat/c06.json', reason: 'missing_field' },
    ],
  );
});

test('CA-6: ruta inexistente, que no es carpeta o sin directorio.json lanza BandejaInvalida con la ruta', async () => {
  const nonexistent = join(root, 'no-exists');
  const file = join(completeInbox, 'directory.json');
  const noDirectory = join(root, 'no-directory');
  await write(noDirectory, { 'email/m01.eml': M01 });
  for (const path of [nonexistent, file, noDirectory]) {
    await assert.rejects(readInbox(path), (e: unknown) => {
      assert.ok(e instanceof InvalidInbox, path);
      assert.ok(e.message.includes(path), `el mensaje nombra ${path}`);
      return true;
    });
  }
});

test('CA-6: una bandeja sin correo/ ni chat/ da 0 mensajes y 0 errores', async () => {
  const empty = join(root, 'empty');
  await write(empty, { 'directory.json': JSON.stringify(DIRECTORY) });
  assert.deepEqual(await readInbox(empty), { messages: [], errors: [], expected: null });
});

test('CA-7: los nombres de adjunto con rutas y caracteres de control salen saneados', async () => {
  const { messages } = await readInbox(completeInbox);
  const names = messages.flatMap((m) => m.attachments.map((a) => a.name));
  assert.deepEqual(names.sort(), ['borrador.pdf', 'captura.png']);
});

test('CA-8: con un correo válido, uno sin From y un chat desconocido hay 1 mensaje y 2 errores con archivo relativo', async () => {
  const path = join(root, 'min');
  await write(path, {
    'directory.json': JSON.stringify(DIRECTORY),
    'email/m01.eml': M01,
    'email/m03.eml': M03,
    'chat/c03.json': CHATS['c03.json'] as string,
  });
  const { messages, errors, expected } = await readInbox(path);
  assert.deepEqual(messages.map((m) => m.sourceId), ['m01@empresa.test']);
  assert.deepEqual(errors, [
    { file: 'email/m03.eml', reason: 'no_sender' },
    { file: 'chat/c03.json', reason: 'unknown_author' },
  ]);
  assert.equal(expected, null, 'sin esperado.json devuelve null');
});

test('CA-8: la bandeja completa lee 4 mensajes en orden (correo primero, alfabético), 7 errores y devuelve esperado.json', async () => {
  const { messages, errors, expected } = await readInbox(completeInbox);
  assert.deepEqual(messages.map((m) => m.sourceId), ['m01@empresa.test', 'eml:m02.eml', 'chat:c01', 'chat:c02']);
  assert.deepEqual(errors, EXPECTED.readErrors);
  assert.deepEqual(expected, EXPECTED);
});
