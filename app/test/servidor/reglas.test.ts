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

// consulta.ts es la consulta de un pedido: lee el detalle del Gestor solo después de que permisos dejó ver contenido o adjuntos.
test('CA-F33: en src/servidor solo consulta.ts lee .campos, y solo ficha.ts (los de un mensaje) y consulta.ts leen .adjuntos', () => {
  assert.deepEqual(archivos(SERVIDOR).filter(({ texto }) => /\.campos\b/.test(texto)).map((f) => f.nombre), ['consulta.ts']);
  assert.deepEqual(archivos(SERVIDOR).filter(({ texto }) => /\.adjuntos\b/.test(texto)).map((f) => f.nombre), ['consulta.ts', 'ficha.ts']);
  const consulta = readFileSync(new URL('consulta.ts', SERVIDOR), 'utf8');
  assert.match(consulta, /const a = await autorizar\(id, usuario, d\);\n  if \(a === undefined\) return undefined;[\s\S]*await d\.contenido\.detalle\(id\)/);
});

test('Los pedidos se consultan al Gestor: src/servidor no lee el resultado del Intake', () => {
  for (const { nombre, texto } of archivos(SERVIDOR)) assert.doesNotMatch(texto, /leerResultado/, nombre);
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

// Lo que va entre los paréntesis de cada enSerie( en circuito.ts, contando paréntesis.
function dentroDeEnSerie(texto: string): string[] {
  const tramos: string[] = [];
  for (const m of texto.matchAll(/\benSerie\(/g)) {
    let abiertos = 0;
    for (let i = m.index + 'enSerie'.length; i < texto.length; i++) {
      if (texto[i] === '(') abiertos++;
      else if (texto[i] === ')' && --abiertos === 0) { tramos.push(texto.slice(m.index, i + 1)); break; }
    }
  }
  return tramos;
}

test('#33: en circuito.ts nada dentro de enSerie( llama a otro servicio (espejo, fetch, permisos)', () => {
  const tramos = dentroDeEnSerie(readFileSync(new URL('circuito.ts', SERVIDOR), 'utf8'));
  assert.ok(tramos.length >= 15, `encontró ${tramos.length} tramos`);
  for (const t of tramos) {
    assert.match(t, /\)$/);
    for (const re of [/\bactualizar\(/, /\bfetch\(/, /\bllamarInterno\(/, /\bo\.permisos\b/, /\bespejo\b/, /\bdecisor\b/]) assert.doesNotMatch(t, re, t.slice(0, 80));
  }
});

test('CA-U28: app/src fuera de contrato/ no menciona camposVisibles, rolSobre, QUE_VE, decidirVisibles ni puedeAcceder', () => {
  const fuera = archivos(APP_SRC).filter(({ nombre }) => !nombre.replaceAll('\\', '/').startsWith('contrato/'));
  assert.ok(fuera.length >= 20, `encontró ${fuera.length} archivos`);
  for (const { nombre, texto } of fuera) {
    for (const palabra of ['camposVisibles', 'rolSobre', 'QUE_VE', 'decidirVisibles', 'puedeAcceder']) {
      assert.doesNotMatch(texto, new RegExp(`\\b${palabra}\\b`), `${nombre}: ${palabra}`);
    }
  }
});

test('CA-U29: main.ts arma el decisor con decisorHttp sobre el mismo destino que fuenteHechosHttp', () => {
  const main = readFileSync(new URL('main.ts', SERVIDOR), 'utf8');
  assert.match(main, /fuenteHechosHttp\(e\.permisos\)/);
  assert.match(main, /decisor:\s*decisorHttp\(e\.permisos\b/);
});
