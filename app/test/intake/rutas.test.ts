import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dentroDelRepo } from '../../src/intake/rutas.ts';
import { SRC_INTAKE } from './rutas-de-prueba.ts';

test('CA-G8: dentroDelRepo reconoce la raíz y sus subcarpetas y rechaza rutas de afuera, también con prefijo parecido', () => {
  const raiz = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
  assert.equal(dentroDelRepo(raiz), true);
  assert.equal(dentroDelRepo(join(raiz, 'app', 'src', 'intake', 'x.json')), true);
  assert.equal(dentroDelRepo(realpathSync(tmpdir())), false);
  assert.equal(dentroDelRepo(raiz + '-otro'), false);
});

test('CA-G8: store.ts y credenciales.ts usan dentroDelRepo y no calculan la raíz del repo por su cuenta', () => {
  for (const archivo of ['store.ts', join('fuentes', 'credenciales.ts')]) {
    const texto = readFileSync(join(SRC_INTAKE, archivo), 'utf8');
    assert.ok(texto.includes('dentroDelRepo'), `${archivo} no usa dentroDelRepo`);
    assert.ok(texto.includes("from '../rutas.ts'") || texto.includes("from './rutas.ts'"), `${archivo} no importa rutas.ts`);
    assert.ok(!texto.includes("new URL('../../'"), `${archivo} calcula la raíz del repo`);
    assert.ok(!texto.includes('raiz + sep'), `${archivo} compara contra la raíz del repo`);
  }
});
