import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const folder = new URL('../../src/contract/', import.meta.url);
const files = readdirSync(folder).filter((f) => f.endsWith('.ts')).sort();
const read = (f: string): string => readFileSync(new URL(f, folder), 'utf8');

test('CA-C4: files in src/contract only import ./*.ts from the same folder or the neutral contract at the root', () => {
  assert.ok(files.length >= 8, 'files missing in src/contract');
  for (const f of files) {
    const src = read(f);
    const specifiers = [...src.matchAll(/from\s+'([^']+)'/g), ...src.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of specifiers) assert.match(e, /^(\.\/[a-z-]+\.ts|\.\.\/\.\.\/\.\.\/contract\/src\/index\.ts)$/, `${f} imports «${e}»`);
    assert.doesNotMatch(src, /\brequire\s*\(/, f);
  }
});

test('CA-C4: index.ts re-exports every file in src/contract', () => {
  const index = read('index.ts');
  const reexported = [...index.matchAll(/export \* from '\.\/([a-z-]+)\.ts'/g)].map((m) => `${m[1]}.ts`).sort();
  assert.deepEqual(reexported, files.filter((f) => f !== 'index.ts'));
});

test('CA-C5: src/contract contains no any, TODO, enum, namespace or boolean', () => {
  const forbidden: readonly (readonly [string, RegExp])[] = [
    ['any', /\bany\b/], ['ALL', /TODO/], ['enum', /\benum\b/], ['namespace', /\bnamespace\b/], ['boolean', /\bboolean\b/],
  ];
  for (const f of files) {
    const src = read(f);
    for (const [name, pattern] of forbidden) assert.doesNotMatch(src, pattern, `${f} contains «${name}»`);
  }
});
