import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
const archivos = readdirSync(SRC).filter((n) => n.endsWith('.ts')).sort();
const leer = (n: string): string => readFileSync(new URL(n, SRC), 'utf8');

test('neutro: src solo importa ./*.ts; nada de app ni de api-permisos', () => {
  for (const n of archivos) {
    const esp = [...leer(n).matchAll(/from\s+'([^']+)'/g), ...leer(n).matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of esp) assert.match(e, /^\.\/[a-z-]+\.ts$/, `${n} importa «${e}»`);
  }
});

test('neutro: index.ts re-exporta todos los archivos de src', () => {
  const re = [...leer('index.ts').matchAll(/export \* from '\.\/([a-z-]+)\.ts'/g)].map((m) => `${m[1]}.ts`).sort();
  assert.deepEqual(re, archivos.filter((n) => n !== 'index.ts'));
});

test('neutro: sin reglas de permisos ni cliente HTTP; solo formato, rutas y firma', () => {
  for (const n of archivos) {
    const t = leer(n);
    for (const p of [/\bfetch\(/, /\bQUE_VE\b/, /function rolSobre\b/, /function camposVisibles\b/, /\bany\b/, /\bboolean\b/, /\benum\b/, /TODO/]) assert.doesNotMatch(t, p, `${n}: ${String(p)}`);
  }
});
