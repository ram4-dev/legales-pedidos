import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const folder = new URL('../../src/contract/', import.meta.url);
const files = readdirSync(folder).filter((f) => f.endsWith('.ts')).sort();
const read = (f: string): string => readFileSync(new URL(f, folder), 'utf8');

test('CA-C4: los archivos de src/contrato solo importan ./*.ts de la misma carpeta o el contrato neutro de la raíz', () => {
  assert.ok(files.length >= 8, 'faltan archivos en src/contrato');
  for (const f of files) {
    const src = read(f);
    const specifiers = [...src.matchAll(/from\s+'([^']+)'/g), ...src.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of specifiers) assert.match(e, /^(\.\/[a-z-]+\.ts|\.\.\/\.\.\/\.\.\/contract\/src\/index\.ts)$/, `${f} importa «${e}»`);
    assert.doesNotMatch(src, /\brequire\s*\(/, f);
  }
});

test('CA-C4: index.ts re-exporta todos los archivos de src/contrato', () => {
  const index = read('index.ts');
  const reexported = [...index.matchAll(/export \* from '\.\/([a-z-]+)\.ts'/g)].map((m) => `${m[1]}.ts`).sort();
  assert.deepEqual(reexported, files.filter((f) => f !== 'index.ts'));
});

test('CA-C5: src/contrato no contiene any, TODO, enum, namespace ni boolean', () => {
  const forbidden: readonly (readonly [string, RegExp])[] = [
    ['any', /\bany\b/], ['ALL', /TODO/], ['enum', /\benum\b/], ['namespace', /\bnamespace\b/], ['boolean', /\bboolean\b/],
  ];
  for (const f of files) {
    const src = read(f);
    for (const [name, pattern] of forbidden) assert.doesNotMatch(src, pattern, `${f} contiene «${name}»`);
  }
});
