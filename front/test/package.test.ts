import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const here = (path: string): URL => new URL(`../${path}`, import.meta.url);
const app = (path: string): URL => new URL(`../../app/${path}`, import.meta.url);
const readJson = (url: URL): Record<string, unknown> => JSON.parse(readFileSync(url, 'utf8')) as Record<string, unknown>;

test('CA-F3: package.json es ESM, pide node >=26, no tiene dependencies de runtime y sus devDependencies son las de app más Playwright 1.64.1, todas fijas', () => {
  const p = readJson(here('package.json'));
  const a = readJson(app('package.json'));
  assert.equal(p['type'], 'module');
  assert.deepEqual(p['engines'], { node: '>=26' });
  assert.equal('dependencies' in p, false);
  const dev = p['devDependencies'] as Record<string, string>;
  for (const [name, version] of Object.entries(a['devDependencies'] as Record<string, string>)) assert.equal(dev[name], version, name);
  assert.equal(dev['@playwright/test'], '1.64.1');
  // La interfaz (React, Vite, Tailwind, Radix) se compila a publico/: el servidor sigue sin dependencias de runtime.
  for (const name of ['react', 'react-dom', 'vite', 'tailwindcss', '@radix-ui/react-dialog']) assert.ok(name in dev, name);
  for (const [name, version] of Object.entries(dev)) assert.match(version, /^\d+\.\d+\.\d+$/, `${name} sin versión fija`);
});

test('CA-F3: tiene los scripts build, start, servidor, typecheck, test, test:unit y test:e2e', () => {
  const s = readJson(here('package.json'))['scripts'] as Record<string, string>;
  assert.equal(s['build'], 'vite build');
  assert.equal(s['start'], 'vite build && node src/launch.ts');
  assert.equal(s['server'], 'node src/server/main.ts');
  assert.equal(s['typecheck'], 'tsc --noEmit && tsc --noEmit -p web');
  assert.equal(s['test:unit'], "node --test 'test/**/*.test.ts'");
  assert.equal(s['test:e2e'], 'vite build && playwright test');
  assert.equal(s['test'], "vite build && node --test 'test/**/*.test.ts' && playwright test");
});

test('CA-F3: existen package-lock.json y .gitignore con node_modules/, test-results/, playwright-report/ y publico/', () => {
  assert.ok(existsSync(here('package-lock.json')));
  const lines = readFileSync(here('.gitignore'), 'utf8').split('\n');
  for (const l of ['node_modules/', 'test-results/', 'playwright-report/', 'public/']) assert.ok(lines.includes(l), l);
});

test('CA-F3: el package-lock fija @playwright/test en 1.64.1', () => {
  const lock = readJson(here('package-lock.json'));
  const packages = lock['packages'] as Record<string, { version?: string }>;
  assert.equal(packages['node_modules/@playwright/test']?.version, '1.64.1');
});

test('CA-F3: tsconfig.json suma dom a las opciones de app', () => {
  const t = readJson(here('tsconfig.json'));
  const a = readJson(app('tsconfig.json'));
  const { lib, ...rest } = t['compilerOptions'] as Record<string, unknown>;
  assert.deepEqual(lib, ['esnext', 'dom', 'dom.iterable']);
  assert.deepEqual(rest, a['compilerOptions']);
  assert.deepEqual(t['include'], ['src', 'test', 'e2e', 'playwright.config.ts', 'vite.config.ts']);
});

test('CA-F3: web/tsconfig.json compila la interfaz con JSX de React y el alias @/', () => {
  const w = readJson(here('web/tsconfig.json'))['compilerOptions'] as Record<string, unknown>;
  assert.equal(w['jsx'], 'react-jsx');
  assert.equal(w['strict'], true);
  assert.equal(w['noUncheckedIndexedAccess'], true);
  assert.deepEqual(w['paths'], { '@/*': ['./src/*'] });
});
