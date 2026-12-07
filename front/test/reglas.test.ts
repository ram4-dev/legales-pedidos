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
interface Importacion { readonly especificador: string; readonly soloTipos: boolean }

// Todas las importaciones de un archivo, también las partidas en varias líneas: `import type` o `export type` son solo tipos.
export function importacionesDe(texto: string): Importacion[] {
  const conLista = [...texto.matchAll(/(?:^|\n)[ \t]*(?:import|export)(\s+type\b)?[^;'"]*?\bfrom\s+'([^']+)'/g)]
    .map((m): Importacion => ({ especificador: m[2] ?? '', soloTipos: m[1] !== undefined }));
  const sinLista = [...texto.matchAll(/(?:^|\n)[ \t]*import\s+'([^']+)'/g), ...texto.matchAll(/\bimport\(\s*'([^']+)'/g)]
    .map((m): Importacion => ({ especificador: m[1] ?? '', soloTipos: false }));
  return [...conLista, ...sinLista];
}

// Lo que rompe la regla del navegador: node:* o cualquier import de valor que no sea ./<nombre>.ts.
export function infraccionesDeImports(texto: string): string[] {
  return importacionesDe(texto).flatMap(({ especificador, soloTipos }) => {
    if (/^node:/.test(especificador)) return [`${especificador} (node:*)`];
    if (/^\.\/[a-z]+\.ts$/.test(especificador) || soloTipos) return [];
    return [`${especificador} (import de valor desde fuera de src/navegador)`];
  });
}

const navegador = (): { nombre: string; texto: string }[] => archivos(new URL('navegador/', SRC), '.ts');
const todoSrc = (): { nombre: string; texto: string }[] => archivos(SRC, '.ts');

test('CA-F33: src/navegador solo importa tipos de fuera de su carpeta y valores de ./<nombre>.ts', () => {
  const fuentes = navegador();
  assert.ok(fuentes.length >= 4);
  assert.ok(fuentes.some(({ texto }) => importacionesDe(texto).length > 0));
  for (const { nombre, texto } of fuentes) assert.deepEqual(infraccionesDeImports(texto), [], nombre);
});

test('CA-F33: la regla de imports también ve los imports partidos en varias líneas', () => {
  const valorPartido = "import {\n  camposVisibles,\n  rolSobre,\n} from '../../../app/src/contrato/index.ts';\n";
  assert.deepEqual(infraccionesDeImports(valorPartido), ['../../../app/src/contrato/index.ts (import de valor desde fuera de src/navegador)']);
  const tipoPartido = "import type {\n  Usuario,\n  Rol,\n} from '../../../app/src/contrato/index.ts';\n";
  assert.deepEqual(infraccionesDeImports(tipoPartido), []);
  assert.deepEqual(infraccionesDeImports("import {\n  el,\n  reemplazar,\n} from './dom.ts';\n"), []);
  assert.deepEqual(infraccionesDeImports("export {\n  a,\n} from '../fuera.ts';\n"), ['../fuera.ts (import de valor desde fuera de src/navegador)']);
  assert.deepEqual(infraccionesDeImports("import { readFile } from 'node:fs/promises';\n"), ['node:fs/promises (node:*)']);
  assert.equal(infraccionesDeImports("const m = await import('../x.ts');\n").length, 1);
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

test('CA-F35: cada estado que el navegador etiqueta con estado-<estado> tiene su color en estilos.css, salvo los grises por defecto', () => {
  const css = readFileSync(new URL('estilos.css', PUBLICO), 'utf8');
  const textos = readFileSync(new URL('navegador/textos.ts', SRC), 'utf8');
  const estados = [...(/export const ESTADOS[^{]*\{([^}]*)\}/.exec(textos)?.[1] ?? '').matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1] ?? '');
  assert.ok(estados.length >= 8);
  const grises = ['recibido', 'en_triage'];
  for (const e of estados.filter((x) => !grises.includes(x))) assert.match(css, new RegExp(`\\.estado-${e}\\b`), e);
  // Y ninguna clase de estado sobra: todas las que define el CSS las aplica el navegador con ese nombre.
  for (const m of css.matchAll(/\.estado-([a-z_]+)/g)) assert.ok(estados.includes(m[1] ?? ''), `.estado-${m[1]} no corresponde a ningún estado`);
});
