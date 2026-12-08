import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { insideRepo } from '../../src/intake/paths.ts';
import { SRC_INTAKE } from './test-paths.ts';

test('CA-G8: dentroDelRepo reconoce la raíz y sus subcarpetas y rechaza rutas de afuera, también con prefijo parecido', () => {
  const root = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
  assert.equal(insideRepo(root), true);
  assert.equal(insideRepo(join(root, 'app', 'src', 'intake', 'x.json')), true);
  assert.equal(insideRepo(realpathSync(tmpdir())), false);
  assert.equal(insideRepo(root + '-other'), false);
});

test('CA-G8: store.ts y credenciales.ts usan dentroDelRepo y no calculan la raíz del repo por su cuenta', () => {
  for (const file of ['store.ts', join('sources', 'credentials.ts')]) {
    const text = readFileSync(join(SRC_INTAKE, file), 'utf8');
    assert.ok(text.includes('insideRepo'), `${file} no usa dentroDelRepo`);
    assert.ok(text.includes("from '../paths.ts'") || text.includes("from './paths.ts'"), `${file} no importa rutas.ts`);
    assert.ok(!text.includes("new URL('../../'"), `${file} calcula la raíz del repo`);
    assert.ok(!text.includes('raiz + sep'), `${file} compara contra la raíz del repo`);
  }
});
