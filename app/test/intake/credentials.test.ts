import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDestination, InvalidCredentials, saveCredentials, readClient, readCredentials,
} from '../../src/intake/sources/credentials.ts';

const ID = 'test-client-id', SECRET = 'not-real-test-secret', REFRESH = 'not-real-test-refresh';
const THREE = { clientId: ID, clientSecret: SECRET, refreshToken: REFRESH };
const THREE_ENV = { GMAIL_CLIENT_ID: ID, GMAIL_CLIENT_SECRET: SECRET, GMAIL_REFRESH_TOKEN: REFRESH };
const INSIDE = fileURLToPath(new URL('../test-credentials.json', import.meta.url));

function withTmp(fn: (tmp: string) => void): void {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  try {
    fn(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function file(tmp: string, name: string, content: unknown): string {
  const path = join(tmp, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content), { mode: 0o600 });
  return path;
}

function rejects(fn: () => unknown, ...parts: string[]): string {
  let message = '';
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof InvalidCredentials);
    message = err.message;
    for (const p of parts) assert.ok(message.includes(p), `«${message}» no contiene «${p}»`);
    return true;
  });
  return message;
}

test('CA-G5: cada valor sale de su variable y, si falta, del archivo de --credentials o GMAIL_CREDENTIALS; sin ruta ni variables lanza CredencialesInvalidas', () => {
  withTmp((tmp) => {
    assert.deepEqual(readCredentials(join(tmp, 'not-exists.json'), THREE_ENV), THREE);

    const complete = file(tmp, 'complete.json', { clientId: 'file-id', clientSecret: SECRET, refreshToken: REFRESH });
    assert.deepEqual(readCredentials(complete, { GMAIL_CLIENT_ID: ID }), THREE);
    assert.deepEqual(readCredentials(undefined, { GMAIL_CREDENTIALS: complete }), { ...THREE, clientId: 'file-id' });

    const other = file(tmp, 'other.json', { clientId: 'other-id', clientSecret: SECRET, refreshToken: REFRESH });
    assert.equal(readCredentials(other, { GMAIL_CREDENTIALS: complete }).clientId, 'other-id');

    assert.equal(readCredentials(complete, { ...THREE_ENV, GMAIL_CLIENT_ID: '' }).clientId, 'file-id');

    rejects(() => readCredentials(undefined, {}), 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'sin archivo');

    const noRefresh = file(tmp, 'sin-refresh.json', { clientId: ID, clientSecret: SECRET });
    const m = rejects(() => readCredentials(noRefresh, {}), 'GMAIL_REFRESH_TOKEN', noRefresh);
    assert.ok(!m.includes(SECRET));
    assert.ok(!m.includes('GMAIL_CLIENT_ID'));
  });
});

test('CA-G5: leerCliente acepta un archivo inexistente si las variables alcanzan', () => {
  withTmp((tmp) => {
    const nonexistent = join(tmp, 'gmail.json');
    assert.deepEqual(readClient(nonexistent, { GMAIL_CLIENT_ID: ID, GMAIL_CLIENT_SECRET: SECRET }), { clientId: ID, clientSecret: SECRET });
    const m = rejects(() => readClient(nonexistent, {}), 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', nonexistent);
    assert.ok(!m.includes('GMAIL_REFRESH_TOKEN'));
  });
});

test('CA-G6: un archivo dentro del repo, que no es regular, con permisos abiertos o con JSON inválido se rechaza sin mostrar su contenido', () => {
  withTmp((tmp) => {
    rejects(() => readCredentials(INSIDE, {}), INSIDE, 'queda dentro del repo');
    assert.equal(existsSync(INSIDE), false);

    const link = join(tmp, 'link.json');
    symlinkSync(fileURLToPath(new URL('../../package.json', import.meta.url)), link);
    const mLink = rejects(() => readCredentials(link, {}), link, 'queda dentro del repo');
    assert.ok(!mLink.includes('postal-mime'));

    const folder = join(tmp, 'folder.json');
    mkdirSync(folder);
    rejects(() => readCredentials(folder, {}), folder, 'no es un archivo regular');

    const open = file(tmp, 'open.json', THREE);
    chmodSync(open, 0o644);
    const mOpen = rejects(() => readCredentials(open, {}), open, 'permisos demasiado abiertos', '0644', 'chmod 600');
    assert.ok(!mOpen.includes(SECRET));

    const broken = file(tmp, 'broken.json', `{"clientId": "${SECRET}",`);
    const mBroken = rejects(() => readCredentials(broken, {}), broken, 'no es un JSON válido');
    assert.ok(!mBroken.includes(SECRET));

    rejects(() => readCredentials(file(tmp, 'list.json', '[]'), {}), 'no es un JSON válido');
    rejects(() => readCredentials(file(tmp, 'number.json', '{"clientId": 5}'), {}), 'no es un JSON válido');
  });
});

test('CA-G7: guardarCredenciales escribe 0600 por temporal y rename, reemplaza el anterior y rechaza destinos dentro del repo o en carpetas inexistentes', () => {
  withTmp((tmp) => {
    const dir = join(tmp, 'destination');
    mkdirSync(dir);
    const path = join(dir, 'gmail.json');
    saveCredentials(path, THREE);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), THREE);
    assert.deepEqual(readdirSync(dir), ['gmail.json']);
    assert.deepEqual(readCredentials(path, {}), THREE);

    saveCredentials(path, { ...THREE, refreshToken: 'not-real-test-other-refresh' });
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).refreshToken, 'not-real-test-other-refresh');
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(dir), ['gmail.json']);

    rejects(() => saveCredentials(INSIDE, THREE), INSIDE, 'queda dentro del repo');
    assert.equal(existsSync(INSIDE), false);

    const before = readdirSync(tmp);
    const noFolder = join(tmp, 'no-exists', 'g.json');
    rejects(() => saveCredentials(noFolder, THREE), noFolder, 'ENOENT');
    assert.deepEqual(readdirSync(tmp), before);

    rejects(() => checkDestination(dir), dir, 'no es un archivo regular');
  });
});
