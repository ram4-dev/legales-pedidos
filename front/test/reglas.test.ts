import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
const WEB = new URL('../web/', import.meta.url);
const WEB_SRC = new URL('../web/src/', import.meta.url);

function archivos(dir: URL, ext: string | readonly string[]): { nombre: string; texto: string }[] {
  const exts = typeof ext === 'string' ? [ext] : ext;
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((n) => exts.some((e) => n.endsWith(e)))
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

// Lo que rompe la regla del navegador: node:* o un import de valor de otro paquete del repo (app, intake, api-permisos) o del servidor.
// Los paquetes de npm de la interfaz y los imports internos (`@/…`, `./…`) están permitidos: el navegador no comparte reglas con el servidor.
export function infraccionesDeImports(texto: string): string[] {
  return importacionesDe(texto).flatMap(({ especificador, soloTipos }) => {
    if (/^node:/.test(especificador)) return [`${especificador} (node:*)`];
    if (soloTipos || !/^\.\.\/|(^|\/)(app|intake|api-permisos|servidor)\//.test(especificador)) return [];
    return [`${especificador} (import de valor desde fuera de web/src)`];
  });
}

const navegador = (): { nombre: string; texto: string }[] => archivos(WEB_SRC, ['.ts', '.tsx']);
// Lo escrito para este repo, sin los componentes copiados de Obsidian UI (components/ui).
const propios = (): { nombre: string; texto: string }[] => navegador().filter(({ nombre }) => !nombre.startsWith('components/ui/'));
const todoSrc = (): { nombre: string; texto: string }[] => archivos(SRC, '.ts');

test('CA-F33: web/src no importa valores de app, intake, api-permisos ni del servidor', () => {
  const fuentes = navegador();
  assert.ok(fuentes.length >= 8);
  assert.ok(fuentes.some(({ texto }) => importacionesDe(texto).length > 0));
  for (const { nombre, texto } of fuentes) assert.deepEqual(infraccionesDeImports(texto), [], nombre);
});

test('CA-F33: la regla de imports también ve los imports partidos en varias líneas', () => {
  const valorPartido = "import {\n  camposVisibles,\n  rolSobre,\n} from '../../../app/src/contrato/index.ts';\n";
  assert.deepEqual(infraccionesDeImports(valorPartido), ['../../../app/src/contrato/index.ts (import de valor desde fuera de web/src)']);
  const tipoPartido = "import type {\n  Usuario,\n  Rol,\n} from '../../../app/src/contrato/index.ts';\n";
  assert.deepEqual(infraccionesDeImports(tipoPartido), []);
  assert.deepEqual(infraccionesDeImports("import {\n  pedir,\n  fijarIdentidad,\n} from '@/api.ts';\n"), []);
  assert.deepEqual(infraccionesDeImports("import { Dialog } from '@radix-ui/react-dialog';\n"), []);
  assert.deepEqual(infraccionesDeImports("export {\n  a,\n} from '../fuera.ts';\n"), ['../fuera.ts (import de valor desde fuera de web/src)']);
  assert.deepEqual(infraccionesDeImports("import { readFile } from 'node:fs/promises';\n"), ['node:fs/promises (node:*)']);
  assert.equal(infraccionesDeImports("const m = await import('../x.ts');\n").length, 1);
});

test('CA-F33: web/src no usa camposVisibles, QUE_VE, rolSobre, decidir ni APIs de HTML en crudo', () => {
  for (const { nombre, texto } of navegador()) {
    for (const re of [/\bcamposVisibles\b/, /\bQUE_VE\b/, /\brolSobre\b/, /\bdecidir\b/, /\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdangerouslySetInnerHTML\b/, /\bdocument\.write\b/, /\beval\s*\(/]) {
      assert.doesNotMatch(texto, re, `${nombre}: ${String(re)}`);
    }
  }
});

test('CA-F36: la interfaz tiene la región aria-live de mensajes y el HTML carga el script como módulo, sin scripts en línea', () => {
  const html = readFileSync(new URL('index.html', WEB), 'utf8');
  assert.match(html, /<script type="module" src="\/src\/main\.tsx"><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'sin scripts en línea');
  const app = readFileSync(new URL('app.tsx', WEB_SRC), 'utf8');
  assert.match(app, /data-testid="mensaje-global"/);
  assert.match(app, /aria-live="polite"/);
});

// El front no importa nada de app/, api-permisos/ ni del Intake, ni siquiera tipos: levantar.ts los lanza como procesos.
test('#33: front/src y web/src no importan nada de app/, api-permisos/ ni del Intake', () => {
  const fuentes = [...todoSrc().map((f) => ({ ...f, nombre: `src/${f.nombre}` })), ...navegador().map((f) => ({ ...f, nombre: `web/src/${f.nombre}` }))];
  assert.ok(fuentes.some(({ nombre }) => nombre === 'src/levantar.ts'));
  assert.ok(fuentes.some(({ nombre }) => nombre === 'web/src/app.tsx'));
  for (const { nombre, texto } of fuentes) {
    for (const { especificador } of importacionesDe(texto)) {
      assert.doesNotMatch(especificador, /(^|\/)(app|api-permisos|intake)(\/|$)/, `${nombre}: ${especificador}`);
    }
  }
  assert.deepEqual(importacionesDe("import type { Usuario } from '../../../app/src/contrato/index.ts';\n").map((i) => i.especificador), ['../../../app/src/contrato/index.ts']);
});

test('CA-F1: un solo .listen( en src/servidor, en http.ts, con 127.0.0.1', () => {
  const con = todoSrc().filter(({ texto }) => texto.includes('.listen('));
  assert.deepEqual(con.map((f) => f.nombre), ['servidor/http.ts']);
  assert.match(con[0]?.texto ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

test('CA-F32: src y web/src no usan console. ni any, TODO, enum, namespace', () => {
  assert.ok(todoSrc().length >= 6);
  for (const { nombre, texto } of [...todoSrc(), ...propios()]) {
    for (const re of [/\bconsole\./, /\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.doesNotMatch(texto, re, `${nombre}: ${String(re)}`);
  }
});

test('CA-F1: solo correos @empresa.test y ningún link http(s) salvo 127.0.0.1', () => {
  const fuentes = [...todoSrc(), ...navegador(), ...archivos(WEB_SRC, '.css'), { nombre: 'web/index.html', texto: readFileSync(new URL('index.html', WEB), 'utf8') }];
  for (const { nombre, texto } of fuentes) {
    for (const m of texto.matchAll(/[\w.+-]+@([\w.-]+)/g)) assert.equal(m[1], 'empresa.test', `${nombre}: ${m[0]}`);
    for (const m of texto.matchAll(/https?:\/\/[^\s'"`)]*/g)) assert.match(m[0], /^http:\/\/127\.0\.0\.1/, `${nombre}: ${m[0]}`);
  }
});

test('CA-F35: cada estado que la interfaz etiqueta tiene su tono y no sobra ninguno', () => {
  const comunes = readFileSync(new URL('components/comunes.tsx', WEB_SRC), 'utf8');
  const textos = readFileSync(new URL('textos.ts', WEB_SRC), 'utf8');
  const claves = (texto: string, nombre: string): string[] =>
    [...(new RegExp(`const ${nombre}[^{]*\\{([^}]*)\\}`).exec(texto)?.[1] ?? '').matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1] ?? '');
  const estados = claves(textos, 'ESTADOS');
  const tonos = claves(comunes, 'TONOS');
  assert.ok(estados.length >= 8);
  for (const e of estados) assert.ok(tonos.includes(e), e);
  for (const t of tonos) assert.ok(estados.includes(t), `el tono ${t} no corresponde a ningún estado`);
});
