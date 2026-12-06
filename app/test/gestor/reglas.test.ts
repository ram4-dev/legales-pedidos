import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const carpeta = (ruta: string): URL => new URL(ruta, import.meta.url);
const listar = (dir: URL): string[] => readdirSync(dir).filter((f) => f.endsWith('.ts')).sort();
const leer = (dir: URL, f: string): string => readFileSync(new URL(f, dir), 'utf8');

const triage = carpeta('../../src/triage/');
const gestor = carpeta('../../src/gestor/');
const archivosTriage = listar(triage);
const archivosGestor = listar(gestor);

const especificadoresDe = (src: string): string[] =>
  [...src.matchAll(/from\s+'([^']+)'/g), ...src.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');

test('CA-T30: src/triage y src/gestor solo importan lo permitido y no usan console ni require', () => {
  assert.ok(archivosTriage.length >= 1, 'faltan archivos en src/triage');
  assert.ok(archivosGestor.length >= 3, 'faltan archivos en src/gestor');
  const grupos: readonly (readonly [string, URL, readonly string[], RegExp])[] = [
    ['triage', triage, archivosTriage, /^(\.\.\/contrato\/[a-z]+\.ts|\.\/[a-z]+\.ts)$/],
    ['gestor', gestor, archivosGestor, /^(\.\.\/contrato\/[a-z]+\.ts|\.\.\/triage\/[a-z]+\.ts|\.\/[a-z]+\.ts|node:crypto)$/],
  ];
  for (const [nombre, dir, archivos, permitido] of grupos) {
    for (const f of archivos) {
      const src = leer(dir, f);
      for (const e of especificadoresDe(src)) assert.match(e, permitido, `${nombre}/${f} importa «${e}»`);
      assert.doesNotMatch(src, /\brequire\s*\(/, `${nombre}/${f} usa require`);
      assert.doesNotMatch(src, /\bconsole\./, `${nombre}/${f} usa console`);
    }
  }
});

test('CA-T30: src/triage y src/gestor no contienen any, TODO, enum ni namespace', () => {
  assert.ok(archivosTriage.length >= 1, 'faltan archivos en src/triage');
  assert.ok(archivosGestor.length >= 3, 'faltan archivos en src/gestor');
  const prohibidas: readonly (readonly [string, RegExp])[] = [
    ['any', /\bany\b/], ['TODO', /TODO/], ['enum', /\benum\b/], ['namespace', /\bnamespace\b/],
  ];
  const todos: readonly (readonly [URL, string])[] = [
    ...archivosTriage.map((f): readonly [URL, string] => [triage, f]),
    ...archivosGestor.map((f): readonly [URL, string] => [gestor, f]),
  ];
  for (const [dir, f] of todos) {
    const src = leer(dir, f);
    for (const [nombre, patron] of prohibidas) assert.doesNotMatch(src, patron, `${f} contiene «${nombre}»`);
  }
});

test('CA-T32: los archivos nuevos solo usan correos de empresa.test y ningún link http', () => {
  assert.ok(archivosTriage.length >= 1, 'faltan archivos en src/triage');
  assert.ok(archivosGestor.length >= 3, 'faltan archivos en src/gestor');
  const dirs = [triage, gestor, carpeta('../triage/'), carpeta('../gestor/')];
  let revisados = 0;
  for (const dir of dirs) {
    for (const f of listar(dir)) {
      if (f === 'reglas.test.ts') continue;
      revisados += 1;
      const src = leer(dir, f);
      for (const m of src.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) assert.match(m[0], /@empresa\.test$/, `${f} tiene el correo «${m[0]}»`);
      assert.doesNotMatch(src, /https?:\/\//, `${f} contiene un link http`);
    }
  }
  assert.ok(revisados >= 4, 'se revisaron muy pocos archivos');
});
