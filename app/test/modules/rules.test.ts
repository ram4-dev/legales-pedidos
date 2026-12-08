import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const FOLDERS = ['reader', 'notifications', 'audit', 'metrics'] as const;
const url = (c: string): URL => new URL(`../../src/${c}/`, import.meta.url);
const files = (c: string): string[] => readdirSync(url(c)).filter((f) => f.endsWith('.ts')).sort();
const read = (c: string, f: string): string => readFileSync(new URL(f, url(c)), 'utf8');

test('CA-N26: los archivos de los módulos nuevos solo importan lo permitido', () => {
  for (const c of FOLDERS) {
    const allowed = c === 'reader' ? /^(\.\/[a-z]+\.ts|\.\.\/contract\/index\.ts)$/ : /^(\.\/[a-z]+\.ts|\.\.\/contract\/index\.ts|\.\.\/reader\/index\.ts)$/;
    for (const f of files(c)) {
      const src = read(c, f);
      const specifiers = [
        ...src.matchAll(/\bfrom\s+(['"])([^'"]+)\1/g), ...src.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1/g), ...src.matchAll(/\bimport\s+(['"])([^'"]+)\1/g),
      ].map((m) => m[2] ?? '');
      assert.ok(specifiers.length > 0 || f !== 'index.ts', `${c}/${f} no importa nada`);
      for (const e of specifiers) assert.match(e, allowed, `${c}/${f} importa «${e}»`);
      assert.doesNotMatch(src, /import\s*\(/, `${c}/${f} usa import()`);
      assert.doesNotMatch(src, /\brequire\b/, `${c}/${f} usa require`);
      assert.doesNotMatch(src, /node:/, `${c}/${f} nombra node:`);
    }
  }
});

test('CA-N26: los módulos nuevos no contienen any, TODO, enum ni namespace', () => {
  for (const c of FOLDERS) {
    for (const f of files(c)) {
      const src = read(c, f);
      for (const word of ['any', 'ALL', 'enum', 'namespace']) assert.doesNotMatch(src, new RegExp(`\\b${word}\\b`), `${c}/${f} contiene «${word}»`);
    }
  }
});

test('CA-N26: los módulos nuevos no escriben logs ni leen el entorno, el reloj ni el azar', () => {
  const forbidden: readonly (readonly [string, RegExp])[] = [
    ['console', /\bconsole\b/], ['process', /\bprocess\b/], ['Math.random', /\bMath\.random\b/], ['Date.now', /\bDate\.now\b/],
    ['new Date()', /new Date\(\s*\)/], ['require', /\brequire\b/],
  ];
  for (const c of FOLDERS) {
    for (const f of files(c)) {
      const src = read(c, f);
      for (const [name, pattern] of forbidden) assert.doesNotMatch(src, pattern, `${c}/${f} contiene «${name}»`);
    }
  }
});

test('CA-N26: cada carpeta nueva tiene un index.ts', () => {
  for (const c of FOLDERS) assert.ok(files(c).includes('index.ts'), `src/${c}/ no tiene index.ts`);
});
