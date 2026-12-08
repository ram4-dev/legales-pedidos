import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { insideRepo } from '../../src/intake/paths.ts';
import { openStore, InvalidBasePath } from '../../src/intake/store.ts';
import { InvalidCredentials, saveCredentials, readCredentials } from '../../src/intake/sources/credentials.ts';

// La raíz del repo se busca por contenido, no contando niveles: así un error de conteo en rutas.ts
// no se copia acá (CA-31-2, CA-31-3, CA-31-4).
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
const UNIQUE = `31-${process.pid}`;
const remove = (...paths: string[]) => {
  for (const r of paths) for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(r + suffix, { force: true });
};

test('CA-31-2: dentroDelRepo es true para la raíz y para front/, api-permisos/, docs/ y app/ del repo, y false para <raíz>-otro y para una ruta fuera del repo', () => {
  for (const path of [
    ROOT,
    join(ROOT, 'x.sqlite'),
    join(ROOT, 'front', 'x.sqlite'),
    join(ROOT, 'permissions-api', 'x.sqlite'),
    join(ROOT, 'docs', 'x.sqlite'),
    join(ROOT, 'app', 'x.sqlite'),
    join(ROOT, 'app', 'src', 'intake', 'x.json'),
  ]) {
    assert.equal(insideRepo(path), true, path);
  }
  for (const path of [ROOT + '-other', join(ROOT + '-other', 'x.sqlite'), realpathSync(tmpdir())]) {
    assert.equal(insideRepo(path), false, path);
  }
});

test('CA-31-3: abrirStore rechaza con RutaBaseInvalida una base en la raíz del repo y en front/, y no crea el archivo', () => {
  const paths = [join(ROOT, `status-${UNIQUE}.sqlite`), join(ROOT, 'front', `status-${UNIQUE}.sqlite`)];
  try {
    for (const path of paths) {
      assert.throws(() => { openStore(path).close(); }, (e: unknown) => e instanceof InvalidBasePath && e.message.includes('queda dentro del repo'), path);
      assert.equal(existsSync(path), false, path);
    }
  } finally {
    remove(...paths);
  }
});

test('CA-31-4: leerCredenciales y guardarCredenciales rechazan un archivo en la raíz del repo y en front/ («queda dentro del repo») y no lo crean', () => {
  const paths = [join(ROOT, `cred-${UNIQUE}.json`), join(ROOT, 'front', `cred-${UNIQUE}.json`)];
  const three = { clientId: 'test-client-id', clientSecret: 'not-real-test-secret', refreshToken: 'not-real-test-refresh' };
  const inside = (e: unknown) => e instanceof InvalidCredentials && e.message.includes('queda dentro del repo');
  try {
    for (const path of paths) {
      assert.throws(() => saveCredentials(path, three), inside, `guardar ${path}`);
      assert.equal(existsSync(path), false, `guardar ${path}`);
      assert.throws(() => readCredentials(path, {}), inside, `leer (no existe) ${path}`);
      // Con el archivo presente (modo 0600, JSON válido) se rechaza igual, por estar dentro del repo.
      writeFileSync(path, JSON.stringify(three), { mode: 0o600 });
      assert.throws(() => readCredentials(path, {}), inside, `leer (existe) ${path}`);
      rmSync(path, { force: true });
    }
  } finally {
    remove(...paths);
  }
});
