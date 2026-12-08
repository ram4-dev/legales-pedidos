import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { toAttachment, sanitizeName } from '../../../src/intake/readers/attachment.ts';

test('sanearNombre descarta rutas y caracteres de control', () => {
  assert.equal(sanitizeName('../../x/evil\u0000.pdf'), 'evil.pdf');
  assert.equal(sanitizeName('C:\\Users\\x\\contrato.docx'), 'contrato.docx');
  assert.equal(sanitizeName('  nda final.pdf  '), 'nda final.pdf');
});

test('sanearNombre de vacío, solo control o undefined da adjunto', () => {
  assert.equal(sanitizeName(''), 'attachment');
  assert.equal(sanitizeName(undefined), 'attachment');
  assert.equal(sanitizeName('folder/'), 'attachment');
  assert.equal(sanitizeName('\u0000\u0007  '), 'attachment');
});

test('sanearNombre corta en 120 caracteres', () => {
  assert.equal(sanitizeName('a'.repeat(300)).length, 120);
  assert.equal(sanitizeName('a'.repeat(120)), 'a'.repeat(120));
});

test('aAdjunto calcula sha256 y bytes y no guarda el contenido', () => {
  const content = new TextEncoder().encode('contenido ficticio');
  const expected = createHash('sha256').update(content).digest('hex');
  const attachment = toAttachment('../nda.pdf', 'application/pdf', content);
  assert.deepEqual(attachment, { name: 'nda.pdf', mimeType: 'application/pdf', sha256: expected, bytes: 18 });
});

test('aAdjunto usa application/octet-stream sin tipo', () => {
  assert.equal(toAttachment('a.bin', undefined, new Uint8Array(0)).mimeType, 'application/octet-stream');
  assert.equal(toAttachment('a.bin', '', new Uint8Array(3)).mimeType, 'application/octet-stream');
});

test('sanearNombre de . o .. da adjunto', () => {
  for (const n of ['.', '..', 'a/..', ' . ']) assert.equal(sanitizeName(n), 'attachment', n);
});

test('sanearNombre corta a 120 code points sin partir surrogates', () => {
  const emojis = sanitizeName('😀'.repeat(200));
  assert.equal([...emojis].length, 120);
  assert.equal(emojis, '😀'.repeat(120));
  assert.equal(sanitizeName('a'.repeat(200)).length, 120);
});

test('sanearNombre reemplaza un surrogate suelto: el nombre queda bien formado y se puede codificar para la descarga', () => {
  const n = sanitizeName('doc-\uD800.pdf');
  assert.equal(n, 'doc-\uFFFD.pdf');
  assert.ok(n.isWellFormed());
  assert.doesNotThrow(() => encodeURIComponent(n));
  assert.equal(sanitizeName('a\uDC00\uD83D\uDE00.pdf'), 'a\uFFFD\uD83D\uDE00.pdf');   // un par válido queda intacto
});
