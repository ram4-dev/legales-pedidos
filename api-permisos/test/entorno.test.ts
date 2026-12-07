import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { leerEntorno } from '../src/entorno.ts';

const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const OK = { URL_APP: 'http://127.0.0.1:8023', SECRETO_SERVICIOS: 's' };
const error = (env: Record<string, string | undefined>): string => {
  const r = leerEntorno(env);
  assert.equal(r.clase, 'error', JSON.stringify(env));
  return r.clase === 'error' ? r.mensaje : '';
};

test('CA-H14: sin entorno válido, leerEntorno da el mensaje fijo en el orden PUERTO, URL_APP, SECRETO_SERVICIOS y sin repetir el valor', () => {
  for (const p of ['abc', '65536', '-1', '']) {
    assert.equal(error({ ...OK, PUERTO: p }), 'api-permisos: PUERTO inválido', p);
    assert.equal(error({ PUERTO: p }), 'api-permisos: PUERTO inválido', p);
  }
  assert.equal(error({ SECRETO_SERVICIOS: 's' }), 'api-permisos: falta URL_APP');
  assert.equal(error({ URL_APP: '', SECRETO_SERVICIOS: 's' }), 'api-permisos: falta URL_APP');
  const invalidas = [
    'no-es-url', 'http://u:p@127.0.0.1:8023', 'http://u@127.0.0.1:8023', 'http://127.0.0.1:8023/base/', 'http://127.0.0.1:8023/x',
    'http://127.0.0.1:8023?x=1', 'http://127.0.0.1:8023/?x=1', 'http://127.0.0.1:8023#f', 'ftp://127.0.0.1', 'http://app.empresa.test',
  ];
  for (const u of invalidas) {
    const m = error({ URL_APP: u, SECRETO_SERVICIOS: 's' });
    assert.equal(m, 'api-permisos: URL_APP inválida', u);
    assert.ok(!m.includes(u), u);
  }
  assert.equal(error({ URL_APP: 'http://127.0.0.1:8023' }), 'api-permisos: falta SECRETO_SERVICIOS');
  assert.equal(error({ URL_APP: 'http://127.0.0.1:8023', SECRETO_SERVICIOS: '' }), 'api-permisos: falta SECRETO_SERVICIOS');
  for (const s of [' s', 's ', 'a b', '\t', 'sécreto', 'ñ', 's\n', '\u0000x', '日本']) {
    const m = error({ URL_APP: 'http://127.0.0.1:8023', SECRETO_SERVICIOS: s });
    assert.equal(m, 'api-permisos: SECRETO_SERVICIOS inválido', JSON.stringify(s));
    assert.ok(!m.includes(s), JSON.stringify(s));
  }
  assert.equal(error({ PUERTO: 'abc', URL_APP: 'http://127.0.0.1:8023', SECRETO_SERVICIOS: ' s' }), 'api-permisos: PUERTO inválido');
});

test('CA-H14: node src/main.ts sin entorno válido termina con código 1, stdout vacío y la línea fija', () => {
  const casos: readonly (readonly [Record<string, string>, string])[] = [
    [{ PUERTO: 'abc' }, 'api-permisos: PUERTO inválido'],
    [{}, 'api-permisos: falta URL_APP'],
    [{ URL_APP: 'http://app.empresa.test', SECRETO_SERVICIOS: 's' }, 'api-permisos: URL_APP inválida'],
    [{ URL_APP: 'http://127.0.0.1:8023' }, 'api-permisos: falta SECRETO_SERVICIOS'],
    [{ URL_APP: 'http://127.0.0.1:8023', SECRETO_SERVICIOS: ' s ' }, 'api-permisos: SECRETO_SERVICIOS inválido'],
  ];
  for (const [extra, esperado] of casos) {
    const env: Record<string, string | undefined> = { ...process.env };
    delete env['URL_APP'];
    delete env['SECRETO_SERVICIOS'];
    delete env['PUERTO'];
    const r = spawnSync(process.execPath, [MAIN], { env: { ...env, ...extra }, encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 1, esperado);
    assert.equal(r.stdout, '', esperado);
    assert.equal(r.stderr.trim(), esperado);
  }
});

test('CA-H15: las URLs de app válidas se guardan como origen sin barra final, con cualquier secreto ASCII imprimible', () => {
  const casos: readonly (readonly [string, string])[] = [
    ['http://127.0.0.1:8023', 'http://127.0.0.1:8023'], ['http://127.0.0.1:8023/', 'http://127.0.0.1:8023'],
    ['http://localhost:8023', 'http://localhost:8023'], ['http://[::1]:8023', 'http://[::1]:8023'],
    ['https://app.empresa.test', 'https://app.empresa.test'],
  ];
  for (const [u, origen] of casos) {
    assert.deepEqual(leerEntorno({ URL_APP: u, SECRETO_SERVICIOS: 's' }), { clase: 'ok', puerto: 8022, app: { url: origen, secreto: 's' } }, u);
  }
  assert.deepEqual(leerEntorno({ PUERTO: '0', URL_APP: 'http://127.0.0.1:8023', SECRETO_SERVICIOS: 'otro' }), { clase: 'ok', puerto: 0, app: { url: 'http://127.0.0.1:8023', secreto: 'otro' } });
});
