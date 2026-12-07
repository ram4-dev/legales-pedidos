import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dentroDelRepo } from '../../src/intake/rutas.ts';
import { abrirStore, RutaBaseInvalida } from '../../src/intake/store.ts';
import { CredencialesInvalidas, guardarCredenciales, leerCredenciales } from '../../src/intake/fuentes/credenciales.ts';

// La raíz del repo se busca por contenido, no contando niveles: así un error de conteo en rutas.ts
// no se copia acá (CA-31-2, CA-31-3, CA-31-4).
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
const UNICO = `31-${process.pid}`;
const borrar = (...rutas: string[]) => {
  for (const r of rutas) for (const sufijo of ['', '-wal', '-shm', '-journal']) rmSync(r + sufijo, { force: true });
};

test('CA-31-2: dentroDelRepo es true para la raíz y para front/, api-permisos/, docs/ y app/ del repo, y false para <raíz>-otro y para una ruta fuera del repo', () => {
  for (const ruta of [
    RAIZ,
    join(RAIZ, 'x.sqlite'),
    join(RAIZ, 'front', 'x.sqlite'),
    join(RAIZ, 'api-permisos', 'x.sqlite'),
    join(RAIZ, 'docs', 'x.sqlite'),
    join(RAIZ, 'app', 'x.sqlite'),
    join(RAIZ, 'app', 'src', 'intake', 'x.json'),
  ]) {
    assert.equal(dentroDelRepo(ruta), true, ruta);
  }
  for (const ruta of [RAIZ + '-otro', join(RAIZ + '-otro', 'x.sqlite'), realpathSync(tmpdir())]) {
    assert.equal(dentroDelRepo(ruta), false, ruta);
  }
});

test('CA-31-3: abrirStore rechaza con RutaBaseInvalida una base en la raíz del repo y en front/, y no crea el archivo', () => {
  const rutas = [join(RAIZ, `estado-${UNICO}.sqlite`), join(RAIZ, 'front', `estado-${UNICO}.sqlite`)];
  try {
    for (const ruta of rutas) {
      assert.throws(() => { abrirStore(ruta).cerrar(); }, (e: unknown) => e instanceof RutaBaseInvalida && e.message.includes('queda dentro del repo'), ruta);
      assert.equal(existsSync(ruta), false, ruta);
    }
  } finally {
    borrar(...rutas);
  }
});

test('CA-31-4: leerCredenciales y guardarCredenciales rechazan un archivo en la raíz del repo y en front/ («queda dentro del repo») y no lo crean', () => {
  const rutas = [join(RAIZ, `cred-${UNICO}.json`), join(RAIZ, 'front', `cred-${UNICO}.json`)];
  const tres = { clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', refreshToken: 'refresh-de-prueba-no-real' };
  const dentro = (e: unknown) => e instanceof CredencialesInvalidas && e.message.includes('queda dentro del repo');
  try {
    for (const ruta of rutas) {
      assert.throws(() => guardarCredenciales(ruta, tres), dentro, `guardar ${ruta}`);
      assert.equal(existsSync(ruta), false, `guardar ${ruta}`);
      assert.throws(() => leerCredenciales(ruta, {}), dentro, `leer (no existe) ${ruta}`);
      // Con el archivo presente (modo 0600, JSON válido) se rechaza igual, por estar dentro del repo.
      writeFileSync(ruta, JSON.stringify(tres), { mode: 0o600 });
      assert.throws(() => leerCredenciales(ruta, {}), dentro, `leer (existe) ${ruta}`);
      rmSync(ruta, { force: true });
    }
  } finally {
    borrar(...rutas);
  }
});
