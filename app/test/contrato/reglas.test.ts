import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const carpeta = new URL('../../src/contrato/', import.meta.url);
const archivos = readdirSync(carpeta).filter((f) => f.endsWith('.ts')).sort();
const leer = (f: string): string => readFileSync(new URL(f, carpeta), 'utf8');

test('CA-C4: los archivos de src/contrato solo importan ./*.ts de la misma carpeta o el contrato neutro de la raíz', () => {
  assert.ok(archivos.length >= 8, 'faltan archivos en src/contrato');
  for (const f of archivos) {
    const src = leer(f);
    const especificadores = [...src.matchAll(/from\s+'([^']+)'/g), ...src.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const e of especificadores) assert.match(e, /^(\.\/[a-z-]+\.ts|\.\.\/\.\.\/\.\.\/contrato\/src\/index\.ts)$/, `${f} importa «${e}»`);
    assert.doesNotMatch(src, /\brequire\s*\(/, f);
  }
});

test('CA-C4: index.ts re-exporta todos los archivos de src/contrato', () => {
  const index = leer('index.ts');
  const reexportados = [...index.matchAll(/export \* from '\.\/([a-z-]+)\.ts'/g)].map((m) => `${m[1]}.ts`).sort();
  assert.deepEqual(reexportados, archivos.filter((f) => f !== 'index.ts'));
});

test('CA-C5: src/contrato no contiene any, TODO, enum, namespace ni boolean', () => {
  const prohibidas: readonly (readonly [string, RegExp])[] = [
    ['any', /\bany\b/], ['TODO', /TODO/], ['enum', /\benum\b/], ['namespace', /\bnamespace\b/], ['boolean', /\bboolean\b/],
  ];
  for (const f of archivos) {
    const src = leer(f);
    for (const [nombre, patron] of prohibidas) assert.doesNotMatch(src, patron, `${f} contiene «${nombre}»`);
  }
});
