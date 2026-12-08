import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Igual que en rutas-repo.test.ts: la raíz del repo se busca por contenido y no se importa de rutas.ts.
function repoRoot(): string {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!(existsSync(join(d, 'app', 'package.json')) && existsSync(join(d, 'front', 'package.json')))) {
    const top = dirname(d);
    assert.notEqual(top, d, 'no se encontró la raíz del repo');
    d = top;
  }
  return realpathSync(d);
}

const ROOT = repoRoot();

function sources(folder: string, extensions: string[]): string[] {
  const base = join(ROOT, folder);
  if (!existsSync(base)) return [];
  return readdirSync(base, { recursive: true, encoding: 'utf8' })
    .filter((rel) => !rel.split(/[\\/]/).includes('node_modules') && extensions.some((e) => rel.endsWith(e)))
    .map((rel) => join(base, rel));
}

test('CA-31-1: el Intake vive en app/src/intake y no queda intake/ ni fixtures sueltas', () => {
  assert.equal(existsSync(join(ROOT, 'intake')), false, 'borrá intake/ (queda node_modules sin versionar)');
  for (const rel of [
    'app/src/intake/cli.ts', 'app/src/intake/paths.ts', 'app/src/intake/store.ts', 'app/src/intake/inbox.ts',
    'app/src/intake/README.md',
    'app/src/intake/fixtures/demo-inbox/directory.json', 'app/src/intake/fixtures/demo-inbox/expected.json',
    'app/test/intake/test-paths.ts',
  ]) {
    assert.ok(existsSync(join(ROOT, rel)), `falta ${rel}`);
  }
  assert.equal(existsSync(join(ROOT, 'app', 'fixtures')), false, 'app/fixtures no debe existir');
  assert.equal(existsSync(join(ROOT, 'app', 'test', 'intake', 'fixtures')), false, 'app/test/intake/fixtures no debe existir');
});

test('CA-31-6: ningún .ts de app/src/intake ni app/test/intake importa el contrato por una ruta de la raíz', () => {
  const fromRoot = /from '(\.\.\/)+app\//;
  const files = [...sources('app/src/intake', ['.ts']), ...sources('app/test/intake', ['.ts'])];
  assert.ok(files.length > 40, `se revisaron solo ${files.length} archivos`);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), fromRoot, file);
  }
  for (const name of ['types.ts', 'events.ts', 'store.ts']) {
    const text = readFileSync(join(ROOT, 'app', 'src', 'intake', name), 'utf8');
    assert.ok(text.includes("from '../contract/"), `${name} no importa el contrato con '../contract/'`);
  }
});

test('CA-31-12: ningún .ts de app/, front/ ni api-permisos/ apunta a una carpeta intake/ de la raíz', () => {
  const toSeparateIntake = new RegExp('\\.\\./intake/' + '(src|fixtures|test)\\b');
  const files = [
    'app/src', 'app/test', 'front/src', 'front/test', 'front/e2e', 'permissions-api/src', 'permissions-api/test',
  ].flatMap((folder) => sources(folder, ['.ts', '.tsx']));
  assert.ok(files.length > 100, `se revisaron solo ${files.length} archivos`);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), toSeparateIntake, file);
  }
});
