import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const aqui = new URL('../../', import.meta.url);
const intake = new URL('../../../intake/', import.meta.url);
const leer = (base: URL, f: string): string => readFileSync(new URL(f, base), 'utf8');

test('CA-C1: app/package.json es ESM, pide node >=26, no tiene dependencies y sus devDependencies son las de intake', () => {
  const app = JSON.parse(leer(aqui, 'package.json'));
  const hermano = JSON.parse(leer(intake, 'package.json'));
  assert.equal(app.type, 'module');
  assert.equal(app.engines.node, '>=26');
  assert.equal('dependencies' in app, false);
  assert.deepEqual(app.devDependencies, hermano.devDependencies);
  assert.deepEqual(app.devDependencies, { typescript: '7.0.2', '@types/node': '26.6.11' });
});

test('CA-C1: existen package-lock.json y .gitignore con node_modules/, y tsconfig.json es igual al de intake', () => {
  assert.ok(leer(aqui, 'package-lock.json').length > 0);
  const lineas = leer(aqui, '.gitignore').split('\n').map((l) => l.trim());
  assert.ok(lineas.includes('node_modules/'));
  assert.equal(leer(aqui, 'tsconfig.json'), leer(intake, 'tsconfig.json'));
});
