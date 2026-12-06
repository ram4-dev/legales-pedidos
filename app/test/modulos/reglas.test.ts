import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const CARPETAS = ['lectura', 'notificaciones', 'auditoria', 'metricas'] as const;
const url = (c: string): URL => new URL(`../../src/${c}/`, import.meta.url);
const archivos = (c: string): string[] => readdirSync(url(c)).filter((f) => f.endsWith('.ts')).sort();
const leer = (c: string, f: string): string => readFileSync(new URL(f, url(c)), 'utf8');

test('CA-N26: los archivos de los módulos nuevos solo importan lo permitido', () => {
  for (const c of CARPETAS) {
    const permitido = c === 'lectura' ? /^(\.\/[a-z]+\.ts|\.\.\/contrato\/index\.ts)$/ : /^(\.\/[a-z]+\.ts|\.\.\/contrato\/index\.ts|\.\.\/lectura\/index\.ts)$/;
    for (const f of archivos(c)) {
      const src = leer(c, f);
      const especificadores = [
        ...src.matchAll(/\bfrom\s+(['"])([^'"]+)\1/g), ...src.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1/g), ...src.matchAll(/\bimport\s+(['"])([^'"]+)\1/g),
      ].map((m) => m[2] ?? '');
      assert.ok(especificadores.length > 0 || f !== 'index.ts', `${c}/${f} no importa nada`);
      for (const e of especificadores) assert.match(e, permitido, `${c}/${f} importa «${e}»`);
      assert.doesNotMatch(src, /import\s*\(/, `${c}/${f} usa import()`);
      assert.doesNotMatch(src, /\brequire\b/, `${c}/${f} usa require`);
      assert.doesNotMatch(src, /node:/, `${c}/${f} nombra node:`);
    }
  }
});

test('CA-N26: los módulos nuevos no contienen any, TODO, enum ni namespace', () => {
  for (const c of CARPETAS) {
    for (const f of archivos(c)) {
      const src = leer(c, f);
      for (const palabra of ['any', 'TODO', 'enum', 'namespace']) assert.doesNotMatch(src, new RegExp(`\\b${palabra}\\b`), `${c}/${f} contiene «${palabra}»`);
    }
  }
});

test('CA-N26: los módulos nuevos no escriben logs ni leen el entorno, el reloj ni el azar', () => {
  const prohibidas: readonly (readonly [string, RegExp])[] = [
    ['console', /\bconsole\b/], ['process', /\bprocess\b/], ['Math.random', /\bMath\.random\b/], ['Date.now', /\bDate\.now\b/],
    ['new Date()', /new Date\(\s*\)/], ['require', /\brequire\b/],
  ];
  for (const c of CARPETAS) {
    for (const f of archivos(c)) {
      const src = leer(c, f);
      for (const [nombre, patron] of prohibidas) assert.doesNotMatch(src, patron, `${c}/${f} contiene «${nombre}»`);
    }
  }
});

test('CA-N26: cada carpeta nueva tiene un index.ts', () => {
  for (const c of CARPETAS) assert.ok(archivos(c).includes('index.ts'), `src/${c}/ no tiene index.ts`);
});
