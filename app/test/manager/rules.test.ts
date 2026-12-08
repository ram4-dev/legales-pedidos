import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const folder = (path: string): URL => new URL(path, import.meta.url);
const list = (dir: URL): string[] => readdirSync(dir).filter((f) => f.endsWith('.ts')).sort();
const read = (dir: URL, f: string): string => readFileSync(new URL(f, dir), 'utf8');

const triage = folder('../../src/triage/');
const manager = folder('../../src/manager/');
const triageFiles = list(triage);
const managerFiles = list(manager);

const specifiersOf = (src: string): string[] =>
  [...src.matchAll(/from\s+'([^']+)'/g), ...src.matchAll(/import\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');

test('CA-T30: src/triage y src/gestor solo importan lo permitido y no usan console ni require', () => {
  assert.ok(triageFiles.length >= 1, 'faltan archivos en src/triage');
  assert.ok(managerFiles.length >= 2, 'faltan archivos en src/gestor');
  const groups: readonly (readonly [string, URL, readonly string[], RegExp])[] = [
    ['triage', triage, triageFiles, /^(\.\.\/contract\/[a-z]+\.ts|\.\/[a-z]+\.ts)$/],
    ['manager', manager, managerFiles, /^(\.\.\/contract\/[a-z]+\.ts|\.\.\/triage\/[a-z]+\.ts|\.\/[a-z]+\.ts|node:crypto)$/],
  ];
  for (const [name, dir, files, allowed] of groups) {
    for (const f of files) {
      const src = read(dir, f);
      for (const e of specifiersOf(src)) assert.match(e, allowed, `${name}/${f} importa «${e}»`);
      assert.doesNotMatch(src, /\brequire\s*\(/, `${name}/${f} usa require`);
      assert.doesNotMatch(src, /\bconsole\./, `${name}/${f} usa console`);
    }
  }
});

test('CA-T30: src/triage y src/gestor no contienen any, TODO, enum ni namespace', () => {
  assert.ok(triageFiles.length >= 1, 'faltan archivos en src/triage');
  assert.ok(managerFiles.length >= 2, 'faltan archivos en src/gestor');
  const forbidden: readonly (readonly [string, RegExp])[] = [
    ['any', /\bany\b/], ['ALL', /TODO/], ['enum', /\benum\b/], ['namespace', /\bnamespace\b/],
  ];
  const all: readonly (readonly [URL, string])[] = [
    ...triageFiles.map((f): readonly [URL, string] => [triage, f]),
    ...managerFiles.map((f): readonly [URL, string] => [manager, f]),
  ];
  for (const [dir, f] of all) {
    const src = read(dir, f);
    for (const [name, pattern] of forbidden) assert.doesNotMatch(src, pattern, `${f} contiene «${name}»`);
  }
});

test('CA-T32: los archivos nuevos solo usan correos de empresa.test y ningún link http', () => {
  assert.ok(triageFiles.length >= 1, 'faltan archivos en src/triage');
  assert.ok(managerFiles.length >= 2, 'faltan archivos en src/gestor');
  const dirs = [triage, manager, folder('../triage/'), folder('../manager/')];
  let reviewed = 0;
  for (const dir of dirs) {
    for (const f of list(dir)) {
      if (f === 'rules.test.ts') continue;
      reviewed += 1;
      const src = read(dir, f);
      for (const m of src.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) assert.match(m[0], /@empresa\.test$/, `${f} tiene el correo «${m[0]}»`);
      assert.doesNotMatch(src, /https?:\/\//, `${f} contiene un link http`);
    }
  }
  assert.ok(reviewed >= 3, 'se revisaron muy pocos archivos');
});
