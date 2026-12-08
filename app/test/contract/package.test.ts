import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const here = new URL('../../', import.meta.url);
const read = (base: URL, f: string): string => readFileSync(new URL(f, base), 'utf8');

test('CA-C1: app/package.json es ESM, pide node >=26, tiene postal-mime como única dependencia y los scripts del Intake', () => {
  const app = JSON.parse(read(here, 'package.json'));
  assert.equal(app.type, 'module');
  assert.equal(app.engines.node, '>=26');
  assert.deepEqual(app.dependencies, { 'postal-mime': '4.2.1' });
  assert.deepEqual(app.devDependencies, { typescript: '7.0.2', '@types/node': '26.6.11' });
  assert.equal(app.scripts['demo-intake'], 'node src/intake/cli.ts src/intake/fixtures/demo-inbox');
  assert.equal(app.scripts.receive, 'node src/intake/receive.ts');
  assert.equal(app.scripts['authorize-gmail'], 'node src/intake/authorize-gmail.ts');
  assert.equal('start' in app.scripts, false);
});

test('CA-C1: existen package-lock.json con postal-mime 4.2.1, .gitignore con node_modules/ y los reportes, y tsconfig.json estricto', () => {
  const lock = JSON.parse(read(here, 'package-lock.json'));
  assert.equal(lock.packages['node_modules/postal-mime'].version, '4.2.1');
  assert.equal(lock.packages[''].dependencies['postal-mime'], '4.2.1');
  const lines = read(here, '.gitignore').split('\n').map((l) => l.trim());
  for (const pattern of ['node_modules/', 'report.json', 'test-report-*.json']) {
    assert.ok(lines.includes(pattern), `falta «${pattern}» en .gitignore`);
  }
  const { include, compilerOptions } = JSON.parse(read(here, 'tsconfig.json'));
  assert.deepEqual(include, ['src', 'test']);
  for (const option of ['strict', 'erasableSyntaxOnly', 'verbatimModuleSyntax', 'noUncheckedIndexedAccess', 'allowImportingTsExtensions', 'noEmit']) {
    assert.equal(compilerOptions[option], true, `tsconfig: ${option} debe ser true`);
  }
});

test('CA-C3: app/README.md explica qué exporta el contrato y cómo importarlo desde un paquete hermano', () => {
  const readme = read(here, 'README.md');
  for (const s of [
    'readSince', 'cursor', 'cursorNumber', 'decide', 'fingerprintOf', 'DocumentRepository', 'empresa.test',
    '../../contract/src/index.ts', '"type": "module"', 'npm ci', 'npm run typecheck', 'npm test',
    'no importa nada fuera de su carpeta', 'nunca llevan contenido', '404', 'permissions-api/src/rules.ts',
  ]) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
});
