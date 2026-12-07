import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
const PUBLICO = new URL('../publico/', import.meta.url);

function archivos(dir: URL, ext: string): { nombre: string; texto: string }[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((n) => n.endsWith(ext))
    .sort()
    .map((nombre) => ({ nombre, texto: readFileSync(new URL(nombre, dir), 'utf8') }));
}
const especificadores = (texto: string): string[] =>
  [...texto.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s+'([^']+)'/g), ...texto.matchAll(/import\(\s*'([^']+)'/g), ...texto.matchAll(/(?:^|\n)\s*import\s+'([^']+)'/g)]
    .map((m) => m[1] ?? '');

const navegador = (): { nombre: string; texto: string }[] => archivos(new URL('navegador/', SRC), '.ts');
const todoSrc = (): { nombre: string; texto: string }[] => archivos(SRC, '.ts');

test('CA-F33: src/navegador solo importa tipos de fuera de su carpeta y valores de ./<nombre>.ts', () => {
  const fuentes = navegador();
  assert.ok(fuentes.length >= 4);
  for (const { nombre, texto } of fuentes) {
    for (const linea of texto.split('\n').filter((l) => /^\s*(import|export)\b.*\bfrom\s+'/.test(l))) {
      const e = /from\s+'([^']+)'/.exec(linea)?.[1] ?? '';
      if (/^\.\/[a-z]+\.ts$/.test(e)) continue;
      assert.match(linea, /^\s*import type\b/, `${nombre}: ${linea}`);
    }
    for (const e of especificadores(texto)) assert.ok(!/^node:/.test(e), `${nombre}: ${e}`);
  }
});

test('CA-F33: src/navegador no usa camposVisibles, QUE_VE, rolSobre, decidir ni APIs de HTML en crudo', () => {
  for (const { nombre, texto } of navegador()) {
    for (const re of [/\bcamposVisibles\b/, /\bQUE_VE\b/, /\brolSobre\b/, /\bdecidir\b/, /\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\.write\b/, /\beval\s*\(/]) {
      assert.doesNotMatch(texto, re, `${nombre}: ${String(re)}`);
    }
  }
});

test('CA-F36: el HTML tiene la región aria-live de mensajes y el script como módulo', () => {
  const html = readFileSync(new URL('index.html', PUBLICO), 'utf8');
  assert.match(html, /data-testid="mensaje-global"/);
  assert.match(html, /aria-live="polite"/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'sin scripts en línea');
});

test('CA-F1: un solo .listen( en src/servidor, en http.ts, con 127.0.0.1', () => {
  const con = todoSrc().filter(({ texto }) => texto.includes('.listen('));
  assert.deepEqual(con.map((f) => f.nombre), ['servidor/http.ts']);
  assert.match(con[0]?.texto ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

test('CA-F32: src no usa console. ni any, TODO, enum, namespace', () => {
  assert.ok(todoSrc().length >= 8);
  for (const { nombre, texto } of todoSrc()) {
    for (const re of [/\bconsole\./, /\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.doesNotMatch(texto, re, `${nombre}: ${String(re)}`);
  }
});

test('CA-F1: solo correos @empresa.test y ningún link http(s) salvo 127.0.0.1', () => {
  const fuentes = [...todoSrc(), ...archivos(PUBLICO, '.html'), ...archivos(PUBLICO, '.css')];
  for (const { nombre, texto } of fuentes) {
    for (const m of texto.matchAll(/[\w.+-]+@([\w.-]+)/g)) assert.equal(m[1], 'empresa.test', `${nombre}: ${m[0]}`);
    for (const m of texto.matchAll(/https?:\/\/[^\s'"`)]*/g)) assert.match(m[0], /^http:\/\/127\.0\.0\.1/, `${nombre}: ${m[0]}`);
  }
});

test('CA-F33: en src/servidor solo ficha.ts lee .campos y .adjuntos de un pedido del Intake', () => {
  const con = archivos(new URL('servidor/', SRC), '.ts').filter(({ texto }) => /\.(campos|adjuntos)\b/.test(texto));
  assert.deepEqual(con.map((f) => f.nombre), ['ficha.ts']);
});
