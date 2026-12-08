import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SRC = new URL('../src/', import.meta.url);
const WEB = new URL('../web/', import.meta.url);
const WEB_SRC = new URL('../web/src/', import.meta.url);

function files(dir: URL, ext: string | readonly string[]): { name: string; text: string }[] {
  const exts = typeof ext === 'string' ? [ext] : ext;
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((n) => exts.some((e) => n.endsWith(e)))
    .sort()
    .map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }));
}
interface Import { readonly specifier: string; readonly onlyTypes: boolean }

// Todas las importaciones de un archivo, también las partidas en varias líneas: `import type` o `export type` son solo tipos.
export function importsOf(text: string): Import[] {
  const withList = [...text.matchAll(/(?:^|\n)[ \t]*(?:import|export)(\s+type\b)?[^;'"]*?\bfrom\s+'([^']+)'/g)]
    .map((m): Import => ({ specifier: m[2] ?? '', onlyTypes: m[1] !== undefined }));
  const noList = [...text.matchAll(/(?:^|\n)[ \t]*import\s+'([^']+)'/g), ...text.matchAll(/\bimport\(\s*'([^']+)'/g)]
    .map((m): Import => ({ specifier: m[1] ?? '', onlyTypes: false }));
  return [...withList, ...noList];
}

// Lo que rompe la regla del navegador: node:* o un import de valor de otro paquete del repo (app, intake, api-permisos) o del servidor.
// Los paquetes de npm de la interfaz y los imports internos (`@/…`, `./…`) están permitidos: el navegador no comparte reglas con el servidor.
export function importViolations(text: string): string[] {
  return importsOf(text).flatMap(({ specifier, onlyTypes }) => {
    if (/^node:/.test(specifier)) return [`${specifier} (node:*)`];
    if (onlyTypes || !/^\.\.\/|(^|\/)(app|intake|permissions-api|server)\//.test(specifier)) return [];
    return [`${specifier} (import de valor desde fuera de web/src)`];
  });
}

const browser = (): { name: string; text: string }[] => files(WEB_SRC, ['.ts', '.tsx']);
// Lo escrito para este repo, sin los componentes copiados de Obsidian UI (components/ui).
const own = (): { name: string; text: string }[] => browser().filter(({ name }) => !name.startsWith('components/ui/'));
const allSrc = (): { name: string; text: string }[] => files(SRC, '.ts');

test('CA-F33: web/src no importa valores de app, intake, api-permisos ni del servidor', () => {
  const sources = browser();
  assert.ok(sources.length >= 8);
  assert.ok(sources.some(({ text }) => importsOf(text).length > 0));
  for (const { name, text } of sources) assert.deepEqual(importViolations(text), [], name);
});

test('CA-F33: la regla de imports también ve los imports partidos en varias líneas', () => {
  const splitValue = "import {\n  visibleFields,\n  roleOn,\n} from '../../../app/src/contract/index.ts';\n";
  assert.deepEqual(importViolations(splitValue), ['../../../app/src/contract/index.ts (import de valor desde fuera de web/src)']);
  const splitType = "import type {\n  User,\n  Role,\n} from '../../../app/src/contract/index.ts';\n";
  assert.deepEqual(importViolations(splitType), []);
  assert.deepEqual(importViolations("import {\n  request,\n  setIdentity,\n} from '@/api.ts';\n"), []);
  assert.deepEqual(importViolations("import { Dialog } from '@radix-ui/react-dialog';\n"), []);
  assert.deepEqual(importViolations("export {\n  a,\n} from '../outside.ts';\n"), ['../outside.ts (import de valor desde fuera de web/src)']);
  assert.deepEqual(importViolations("import { readFile } from 'node:fs/promises';\n"), ['node:fs/promises (node:*)']);
  assert.equal(importViolations("const m = await import('../x.ts');\n").length, 1);
});

test('CA-F33: web/src no usa camposVisibles, QUE_VE, rolSobre, decidir ni APIs de HTML en crudo', () => {
  for (const { name, text } of browser()) {
    for (const re of [/\bvisibleFields\b/, /\bWHAT_SEES\b/, /\broleOn\b/, /\bdecide\w*\(/, /\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdangerouslySetInnerHTML\b/, /\bdocument\.write\b/, /\beval\s*\(/]) {
      assert.doesNotMatch(text, re, `${name}: ${String(re)}`);
    }
  }
});

test('CA-F36: la interfaz tiene la región aria-live de mensajes y el HTML carga el script como módulo, sin scripts en línea', () => {
  const html = readFileSync(new URL('index.html', WEB), 'utf8');
  assert.match(html, /<script type="module" src="\/src\/main\.tsx"><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'sin scripts en línea');
  const app = readFileSync(new URL('app.tsx', WEB_SRC), 'utf8');
  assert.match(app, /data-testid="message-global"/);
  assert.match(app, /aria-live="polite"/);
});

// El front no importa nada de app/, api-permisos/ ni del Intake, ni siquiera tipos: levantar.ts los lanza como procesos.
test('#33: front/src y web/src no importan nada de app/, api-permisos/ ni del Intake', () => {
  const sources = [...allSrc().map((f) => ({ ...f, name: `src/${f.name}` })), ...browser().map((f) => ({ ...f, name: `web/src/${f.name}` }))];
  assert.ok(sources.some(({ name }) => name === 'src/launch.ts'));
  assert.ok(sources.some(({ name }) => name === 'web/src/app.tsx'));
  for (const { name, text } of sources) {
    for (const { specifier } of importsOf(text)) {
      assert.doesNotMatch(specifier, /(^|\/)(app|permissions-api|intake)(\/|$)/, `${name}: ${specifier}`);
    }
  }
  assert.deepEqual(importsOf("import type { User } from '../../../app/src/contract/index.ts';\n").map((i) => i.specifier), ['../../../app/src/contract/index.ts']);
});

test('CA-F1: un solo .listen( en src/servidor, en http.ts, con 127.0.0.1', () => {
  const withIt = allSrc().filter(({ text }) => text.includes('.listen('));
  assert.deepEqual(withIt.map((f) => f.name), ['server/http.ts']);
  assert.match(withIt[0]?.text ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

test('CA-F32: src y web/src no usan console. ni any, TODO, enum, namespace', () => {
  assert.ok(allSrc().length >= 6);
  for (const { name, text } of [...allSrc(), ...own()]) {
    for (const re of [/\bconsole\./, /\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.doesNotMatch(text, re, `${name}: ${String(re)}`);
  }
});

test('CA-F1: solo correos @empresa.test y ningún link http(s) salvo 127.0.0.1', () => {
  const sources = [...allSrc(), ...browser(), ...files(WEB_SRC, '.css'), { name: 'web/index.html', text: readFileSync(new URL('index.html', WEB), 'utf8') }];
  for (const { name, text } of sources) {
    for (const m of text.matchAll(/[\w.+-]+@([\w.-]+)/g)) assert.equal(m[1], 'empresa.test', `${name}: ${m[0]}`);
    for (const m of text.matchAll(/https?:\/\/[^\s'"`)]*/g)) assert.match(m[0], /^http:\/\/127\.0\.0\.1/, `${name}: ${m[0]}`);
  }
});

test('CA-F35: cada estado que la interfaz etiqueta tiene su tono y no sobra ninguno', () => {
  const common = readFileSync(new URL('components/common.tsx', WEB_SRC), 'utf8');
  const texts = readFileSync(new URL('texts.ts', WEB_SRC), 'utf8');
  const keys = (text: string, name: string): string[] =>
    [...(new RegExp(`const ${name}[^{]*\\{([^}]*)\\}`).exec(text)?.[1] ?? '').matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1] ?? '');
  const statuses = keys(texts, 'STATUSES');
  const tones = keys(common, 'TONES');
  assert.ok(statuses.length >= 8);
  for (const e of statuses) assert.ok(tones.includes(e), e);
  for (const t of tones) assert.ok(statuses.includes(t), `el tono ${t} no corresponde a ningún estado`);
});
