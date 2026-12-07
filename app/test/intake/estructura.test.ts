import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Igual que en rutas-repo.test.ts: la raíz del repo se busca por contenido y no se importa de rutas.ts.
function raizDelRepo(): string {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!(existsSync(join(d, 'app', 'package.json')) && existsSync(join(d, 'front', 'package.json')))) {
    const arriba = dirname(d);
    assert.notEqual(arriba, d, 'no se encontró la raíz del repo');
    d = arriba;
  }
  return realpathSync(d);
}

const RAIZ = raizDelRepo();

function fuentes(carpeta: string, extensiones: string[]): string[] {
  const base = join(RAIZ, carpeta);
  if (!existsSync(base)) return [];
  return readdirSync(base, { recursive: true, encoding: 'utf8' })
    .filter((rel) => !rel.split(/[\\/]/).includes('node_modules') && extensiones.some((e) => rel.endsWith(e)))
    .map((rel) => join(base, rel));
}

test('CA-31-1: el Intake vive en app/src/intake y no queda intake/ ni fixtures sueltas', () => {
  assert.equal(existsSync(join(RAIZ, 'intake')), false, 'borrá intake/ (queda node_modules sin versionar)');
  for (const rel of [
    'app/src/intake/cli.ts', 'app/src/intake/rutas.ts', 'app/src/intake/store.ts', 'app/src/intake/bandeja.ts',
    'app/src/intake/README.md',
    'app/src/intake/fixtures/bandeja-demo/directorio.json', 'app/src/intake/fixtures/bandeja-demo/esperado.json',
    'app/test/intake/rutas-de-prueba.ts',
  ]) {
    assert.ok(existsSync(join(RAIZ, rel)), `falta ${rel}`);
  }
  assert.equal(existsSync(join(RAIZ, 'app', 'fixtures')), false, 'app/fixtures no debe existir');
  assert.equal(existsSync(join(RAIZ, 'app', 'test', 'intake', 'fixtures')), false, 'app/test/intake/fixtures no debe existir');
});

test('CA-31-6: ningún .ts de app/src/intake ni app/test/intake importa el contrato por una ruta de la raíz', () => {
  const desdeRaiz = /from '(\.\.\/)+app\//;
  const archivos = [...fuentes('app/src/intake', ['.ts']), ...fuentes('app/test/intake', ['.ts'])];
  assert.ok(archivos.length > 40, `se revisaron solo ${archivos.length} archivos`);
  for (const archivo of archivos) {
    assert.doesNotMatch(readFileSync(archivo, 'utf8'), desdeRaiz, archivo);
  }
  for (const nombre of ['tipos.ts', 'hechos.ts', 'store.ts']) {
    const texto = readFileSync(join(RAIZ, 'app', 'src', 'intake', nombre), 'utf8');
    assert.ok(texto.includes("from '../contrato/"), `${nombre} no importa el contrato con '../contrato/'`);
  }
});

test('CA-31-12: ningún .ts de app/, front/ ni api-permisos/ apunta a una carpeta intake/ de la raíz', () => {
  const aIntakeAparte = new RegExp('\\.\\./intake/' + '(src|fixtures|test)\\b');
  const archivos = [
    'app/src', 'app/test', 'front/src', 'front/test', 'front/e2e', 'api-permisos/src', 'api-permisos/test',
  ].flatMap((carpeta) => fuentes(carpeta, ['.ts', '.tsx']));
  assert.ok(archivos.length > 100, `se revisaron solo ${archivos.length} archivos`);
  for (const archivo of archivos) {
    assert.doesNotMatch(readFileSync(archivo, 'utf8'), aIntakeAparte, archivo);
  }
});
