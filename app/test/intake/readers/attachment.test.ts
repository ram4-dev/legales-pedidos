import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { toAttachment, sanitizeName } from '../../../src/intake/readers/attachment.ts';

test('sanitizeName drops paths and control characters', () => {
  assert.equal(sanitizeName('../../x/evil\u0000.pdf'), 'evil.pdf');
  assert.equal(sanitizeName('C:\\Users\\x\\contrato.docx'), 'contrato.docx');
  assert.equal(sanitizeName('  nda final.pdf  '), 'nda final.pdf');
});

test('sanitizeName of empty, control-only or undefined gives attachment', () => {
  assert.equal(sanitizeName(''), 'attachment');
  assert.equal(sanitizeName(undefined), 'attachment');
  assert.equal(sanitizeName('folder/'), 'attachment');
  assert.equal(sanitizeName('\u0000\u0007  '), 'attachment');
});

test('sanitizeName cuts at 120 characters', () => {
  assert.equal(sanitizeName('a'.repeat(300)).length, 120);
  assert.equal(sanitizeName('a'.repeat(120)), 'a'.repeat(120));
});

test('toAttachment computes sha256 and bytes and does not keep the content', () => {
  const content = new TextEncoder().encode('contenido ficticio');
  const expected = createHash('sha256').update(content).digest('hex');
  const attachment = toAttachment('../nda.pdf', 'application/pdf', content);
  assert.deepEqual(attachment, { name: 'nda.pdf', mimeType: 'application/pdf', sha256: expected, bytes: 18 });
});

test('toAttachment uses application/octet-stream when there is no type', () => {
  assert.equal(toAttachment('a.bin', undefined, new Uint8Array(0)).mimeType, 'application/octet-stream');
  assert.equal(toAttachment('a.bin', '', new Uint8Array(3)).mimeType, 'application/octet-stream');
});

test('sanitizeName of . or .. gives attachment', () => {
  for (const n of ['.', '..', 'a/..', ' . ']) assert.equal(sanitizeName(n), 'attachment', n);
});

test('sanitizeName cuts at 120 code points without splitting surrogates', () => {
  const emojis = sanitizeName('😀'.repeat(200));
  assert.equal([...emojis].length, 120);
  assert.equal(emojis, '😀'.repeat(120));
  assert.equal(sanitizeName('a'.repeat(200)).length, 120);
});

test('sanitizeName replaces a lone surrogate: the name is well formed and can be encoded for download', () => {
  const n = sanitizeName('doc-\uD800.pdf');
  assert.equal(n, 'doc-\uFFFD.pdf');
  assert.ok(n.isWellFormed());
  assert.doesNotThrow(() => encodeURIComponent(n));
  assert.equal(sanitizeName('a\uDC00\uD83D\uDE00.pdf'), 'a\uFFFD\uD83D\uDE00.pdf');   // a valid pair stays intact
});
