import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const aqui = (ruta: string): URL => new URL(`../${ruta}`, import.meta.url);
const app = (ruta: string): URL => new URL(`../../app/${ruta}`, import.meta.url);
const leerJson = (url: URL): Record<string, unknown> => JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>;

test('CA-F3: package.json es ESM, pide node >=26, no tiene dependencies y suma Playwright 1.64.1 fijo a las devDependencies de app', () => {
  const p = leerJson(aqui('package.json'));
  const a = leerJson(app('package.json'));
  assert.equal(p['type'], 'module');
  assert.deepEqual(p['engines'], { node: '>=26' });
  assert.equal('dependencies' in p, false);
  assert.deepEqual(p['devDependencies'], { ...(a['devDependencies'] as object), '@playwright/test': '1.64.1' });
});

test('CA-F3: tiene los scripts start, typecheck, test, test:unit y test:e2e', () => {
  const s = leerJson(aqui('package.json'))['scripts'] as Record<string, string>;
  assert.equal(s['start'], 'node src/servidor/main.ts');
  assert.equal(s['typecheck'], 'tsc --noEmit');
  assert.equal(s['test:unit'], "node --test 'test/**/*.test.ts'");
  assert.equal(s['test:e2e'], 'playwright test');
  assert.equal(s['test'], "node --test 'test/**/*.test.ts' && playwright test");
});

test('CA-F3: existen package-lock.json y .gitignore con node_modules/, test-results/ y playwright-report/', () => {
  assert.ok(existsSync(aqui('package-lock.json')));
  const lineas = readFileSync(aqui('.gitignore'), 'utf8').split('\n');
  for (const l of ['node_modules/', 'test-results/', 'playwright-report/']) assert.ok(lineas.includes(l), l);
});

test('CA-F3: el package-lock fija @playwright/test en 1.64.1', () => {
  const lock = leerJson(aqui('package-lock.json'));
  const paquetes = lock['packages'] as Record<string, { version?: string }>;
  assert.equal(paquetes['node_modules/@playwright/test']?.version, '1.64.1');
});

test('CA-F3: tsconfig.json suma dom a las opciones de app', () => {
  const t = leerJson(aqui('tsconfig.json'));
  const a = leerJson(app('tsconfig.json'));
  const { lib, ...resto } = t['compilerOptions'] as Record<string, unknown>;
  assert.deepEqual(lib, ['esnext', 'dom', 'dom.iterable']);
  assert.deepEqual(resto, a['compilerOptions']);
  assert.deepEqual(t['include'], ['src', 'test', 'e2e', 'playwright.config.ts']);
});
