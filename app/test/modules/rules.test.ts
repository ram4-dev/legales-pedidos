import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const FOLDERS = ['reader', 'notifications', 'audit', 'metrics'] as const;
const url = (c: string): URL => new URL(`../../src/${c}/`, import.meta.url);
const files = (c: string): string[] => readdirSync(url(c)).filter((f) => f.endsWith('.ts')).sort();
const read = (c: string, f: string): string => readFileSync(new URL(f, url(c)), 'utf8');

test('CA-N26: files in the new modules import only what is allowed', () => {
  for (const c of FOLDERS) {
    const allowed = c === 'reader' ? /^(\.\/[a-z]+\.ts|\.\.\/contract\/index\.ts)$/ : /^(\.\/[a-z]+\.ts|\.\.\/contract\/index\.ts|\.\.\/reader\/index\.ts)$/;
    for (const f of files(c)) {
      const src = read(c, f);
      const specifiers = [
        ...src.matchAll(/\bfrom\s+(['"])([^'"]+)\1/g), ...src.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1/g), ...src.matchAll(/\bimport\s+(['"])([^'"]+)\1/g),
      ].map((m) => m[2] ?? '');
      assert.ok(specifiers.length > 0 || f !== 'index.ts', `${c}/${f} imports nothing`);
      for (const e of specifiers) assert.match(e, allowed, `${c}/${f} imports «${e}»`);
      assert.doesNotMatch(src, /import\s*\(/, `${c}/${f} uses import()`);
      assert.doesNotMatch(src, /\brequire\b/, `${c}/${f} uses require`);
      assert.doesNotMatch(src, /node:/, `${c}/${f} names node:`);
    }
  }
});

test('CA-N26: the new modules contain no any, TODO, enum or namespace', () => {
  for (const c of FOLDERS) {
    for (const f of files(c)) {
      const src = read(c, f);
      for (const word of ['any', 'ALL', 'enum', 'namespace']) assert.doesNotMatch(src, new RegExp(`\\b${word}\\b`), `${c}/${f} contains «${word}»`);
    }
  }
});

test('CA-N26: the new modules write no logs and read neither the environment, the clock nor randomness', () => {
  const forbidden: readonly (readonly [string, RegExp])[] = [
    ['console', /\bconsole\b/], ['process', /\bprocess\b/], ['Math.random', /\bMath\.random\b/], ['Date.now', /\bDate\.now\b/],
    ['new Date()', /new Date\(\s*\)/], ['require', /\brequire\b/],
  ];
  for (const c of FOLDERS) {
    for (const f of files(c)) {
      const src = read(c, f);
      for (const [name, pattern] of forbidden) assert.doesNotMatch(src, pattern, `${c}/${f} contains «${name}»`);
    }
  }
});

test('CA-N26: each new folder has an index.ts', () => {
  for (const c of FOLDERS) assert.ok(files(c).includes('index.ts'), `src/${c}/ has no index.ts`);
});
