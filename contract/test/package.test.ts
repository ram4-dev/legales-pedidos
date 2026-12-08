import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
const files = readdirSync(SRC).filter((n) => n.endsWith('.ts')).sort();
const read = (n: string): string => readFileSync(new URL(n, SRC), 'utf8');

test('neutral: src only imports ./*.ts; nothing from app or permissions-api', () => {
  for (const n of files) {
    const imports = [...read(n).matchAll(/from\s+'([^']+)'/g), ...read(n).matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of imports) assert.match(e, /^\.\/[a-z-]+\.ts$/, `${n} imports «${e}»`);
  }
});

test('neutral: index.ts re-exports every file in src', () => {
  const re = [...read('index.ts').matchAll(/export \* from '\.\/([a-z-]+)\.ts'/g)].map((m) => `${m[1]}.ts`).sort();
  assert.deepEqual(re, files.filter((n) => n !== 'index.ts'));
});

test('neutral: no permission rules or HTTP client; only format, paths and signature', () => {
  for (const n of files) {
    const t = read(n);
    for (const p of [/\bfetch\(/, /\bWHAT_SEES\b/, /function roleOn\b/, /function visibleFields\b/, /\bany\b/, /\bboolean\b/, /\benum\b/, /TODO/]) assert.doesNotMatch(t, p, `${n}: ${String(p)}`);
  }
});
