import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SERVIDOR = new URL('../../src/servidor/', import.meta.url);
const APP_SRC = new URL('../../src/', import.meta.url);
const archivos = (dir: URL): { nombre: string; texto: string }[] => readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .filter((n) => n.endsWith('.ts')).sort().map((nombre) => ({ nombre, texto: readFileSync(new URL(nombre, dir), 'utf8') }));

test('#33: un solo .listen( en src/servidor, en http.ts, con 127.0.0.1', () => {
  const con = archivos(SERVIDOR).filter(({ texto }) => texto.includes('.listen('));
  assert.deepEqual(con.map((f) => f.nombre), ['http.ts']);
  assert.match(con[0]?.texto ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

test('CA-F33: en src/servidor solo ficha.ts lee .campos y .adjuntos de un pedido del Intake', () => {
  const con = archivos(SERVIDOR).filter(({ texto }) => /\.(campos|adjuntos)\b/.test(texto));
  assert.deepEqual(con.map((f) => f.nombre), ['ficha.ts']);
});

test('CA-F32: src/servidor no usa console. ni any, TODO, enum, namespace', () => {
  assert.ok(archivos(SERVIDOR).length >= 7);
  for (const { nombre, texto } of archivos(SERVIDOR)) {
    for (const re of [/\bconsole\./, /\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.doesNotMatch(texto, re, `${nombre}: ${String(re)}`);
  }
});

test('#33: nada de app/src importa de api-permisos/ ni de front/', () => {
  for (const { nombre, texto } of archivos(APP_SRC)) {
    for (const m of texto.matchAll(/\bfrom\s+'([^']+)'|\bimport\s*\(\s*'([^']+)'/g)) {
      assert.doesNotMatch(m[1] ?? m[2] ?? '', /(^|\/)(api-permisos|front)\//, nombre);
    }
  }
});
