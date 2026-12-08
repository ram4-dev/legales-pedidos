import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const here = new URL('../../', import.meta.url);
const read = (base: URL, f: string): string => readFileSync(new URL(f, base), 'utf8');

test('CA-C1: app/package.json is ESM, requires node >=26, has postal-mime as its only dependency and the Intake scripts', () => {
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

test('CA-C1: package-lock.json with postal-mime 4.2.1, .gitignore with node_modules/ and the reports, and a strict tsconfig.json exist', () => {
  const lock = JSON.parse(read(here, 'package-lock.json'));
  assert.equal(lock.packages['node_modules/postal-mime'].version, '4.2.1');
  assert.equal(lock.packages[''].dependencies['postal-mime'], '4.2.1');
  const lines = read(here, '.gitignore').split('\n').map((l) => l.trim());
  for (const pattern of ['node_modules/', 'report.json', 'test-report-*.json']) {
    assert.ok(lines.includes(pattern), `missing «${pattern}» in .gitignore`);
  }
  const { include, compilerOptions } = JSON.parse(read(here, 'tsconfig.json'));
  assert.deepEqual(include, ['src', 'test']);
  for (const option of ['strict', 'erasableSyntaxOnly', 'verbatimModuleSyntax', 'noUncheckedIndexedAccess', 'allowImportingTsExtensions', 'noEmit']) {
    assert.equal(compilerOptions[option], true, `tsconfig: ${option} must be true`);
  }
});

test('CA-C3: app/README.md explains what the contract exports and how to import it from a sibling package', () => {
  const readme = read(here, 'README.md');
  for (const s of [
    'readSince', 'cursor', 'cursorNumber', 'decide', 'fingerprintOf', 'DocumentRepository', 'empresa.test',
    '../../contract/src/index.ts', '"type": "module"', 'npm ci', 'npm run typecheck', 'npm test',
    'imports nothing outside its folder', 'never carry content', '404', 'permissions-api/src/rules.ts',
  ]) {
    assert.ok(readme.includes(s), `missing «${s}»`);
  }
});
