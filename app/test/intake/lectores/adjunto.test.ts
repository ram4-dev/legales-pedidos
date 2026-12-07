import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { aAdjunto, sanearNombre } from '../../../src/intake/lectores/adjunto.ts';

test('sanearNombre descarta rutas y caracteres de control', () => {
  assert.equal(sanearNombre('../../x/evil\u0000.pdf'), 'evil.pdf');
  assert.equal(sanearNombre('C:\\Users\\x\\contrato.docx'), 'contrato.docx');
  assert.equal(sanearNombre('  nda final.pdf  '), 'nda final.pdf');
});

test('sanearNombre de vacío, solo control o undefined da adjunto', () => {
  assert.equal(sanearNombre(''), 'adjunto');
  assert.equal(sanearNombre(undefined), 'adjunto');
  assert.equal(sanearNombre('carpeta/'), 'adjunto');
  assert.equal(sanearNombre('\u0000\u0007  '), 'adjunto');
});

test('sanearNombre corta en 120 caracteres', () => {
  assert.equal(sanearNombre('a'.repeat(300)).length, 120);
  assert.equal(sanearNombre('a'.repeat(120)), 'a'.repeat(120));
});

test('aAdjunto calcula sha256 y bytes y no guarda el contenido', () => {
  const contenido = new TextEncoder().encode('contenido ficticio');
  const esperado = createHash('sha256').update(contenido).digest('hex');
  const adjunto = aAdjunto('../nda.pdf', 'application/pdf', contenido);
  assert.deepEqual(adjunto, { nombre: 'nda.pdf', tipoMime: 'application/pdf', sha256: esperado, bytes: 18 });
});

test('aAdjunto usa application/octet-stream sin tipo', () => {
  assert.equal(aAdjunto('a.bin', undefined, new Uint8Array(0)).tipoMime, 'application/octet-stream');
  assert.equal(aAdjunto('a.bin', '', new Uint8Array(3)).tipoMime, 'application/octet-stream');
});

test('sanearNombre de . o .. da adjunto', () => {
  for (const n of ['.', '..', 'a/..', ' . ']) assert.equal(sanearNombre(n), 'adjunto', n);
});

test('sanearNombre corta a 120 code points sin partir surrogates', () => {
  const emojis = sanearNombre('😀'.repeat(200));
  assert.equal([...emojis].length, 120);
  assert.equal(emojis, '😀'.repeat(120));
  assert.equal(sanearNombre('a'.repeat(200)).length, 120);
});

test('sanearNombre reemplaza un surrogate suelto: el nombre queda bien formado y se puede codificar para la descarga', () => {
  const n = sanearNombre('doc-\uD800.pdf');
  assert.equal(n, 'doc-\uFFFD.pdf');
  assert.ok(n.isWellFormed());
  assert.doesNotThrow(() => encodeURIComponent(n));
  assert.equal(sanearNombre('a\uDC00\uD83D\uDE00.pdf'), 'a\uFFFD\uD83D\uDE00.pdf');   // un par válido queda intacto
});
