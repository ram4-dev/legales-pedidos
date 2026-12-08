import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { leerEntorno } from '../src/entorno.ts';

const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const error = (env: Record<string, string | undefined>): string => {
  const r = leerEntorno(env);
  assert.equal(r.clase, 'error', JSON.stringify(env));
  return r.clase === 'error' ? r.mensaje : '';
};

test('CA-H14: sin entorno válido, leerEntorno da el mensaje fijo en el orden PUERTO, SECRETO_SERVICIOS y sin repetir el valor', () => {
  for (const p of ['abc', '65536', '-1', '']) {
    assert.equal(error({ SECRETO_SERVICIOS: 's', PUERTO: p }), 'api-permisos: PUERTO inválido', p);
    assert.equal(error({ PUERTO: p }), 'api-permisos: PUERTO inválido', p);
  }
  assert.equal(error({}), 'api-permisos: falta SECRETO_SERVICIOS');
  assert.equal(error({ SECRETO_SERVICIOS: '' }), 'api-permisos: falta SECRETO_SERVICIOS');
  for (const s of [' s', 's ', 'a b', '\t', 'sécreto', 'ñ', 's\n', '\u0000x', '日本']) {
    const m = error({ SECRETO_SERVICIOS: s });
    assert.equal(m, 'api-permisos: SECRETO_SERVICIOS inválido', JSON.stringify(s));
    assert.ok(!m.includes(s), JSON.stringify(s));
  }
  assert.equal(error({ PUERTO: 'abc', SECRETO_SERVICIOS: ' s' }), 'api-permisos: PUERTO inválido');
});

test('CA-H14: node src/main.ts sin entorno válido termina con código 1, stdout vacío y la línea fija', () => {
  const casos: readonly (readonly [Record<string, string>, string])[] = [
    [{ PUERTO: 'abc' }, 'api-permisos: PUERTO inválido'],
    [{}, 'api-permisos: falta SECRETO_SERVICIOS'],
    [{ SECRETO_SERVICIOS: ' s ' }, 'api-permisos: SECRETO_SERVICIOS inválido'],
  ];
  for (const [extra, esperado] of casos) {
    const env: Record<string, string | undefined> = { ...process.env };
    delete env['SECRETO_SERVICIOS'];
    delete env['PUERTO'];
    const r = spawnSync(process.execPath, [MAIN], { env: { ...env, ...extra }, encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 1, esperado);
    assert.equal(r.stdout, '', esperado);
    assert.equal(r.stderr.trim(), esperado);
  }
});

test('CA-H15: con cualquier secreto ASCII imprimible arranca en 8022 por defecto; URL_APP ya no se pide ni se lee', () => {
  assert.deepEqual(leerEntorno({ SECRETO_SERVICIOS: 's' }), { clase: 'ok', puerto: 8022, secreto: 's' });
  assert.deepEqual(leerEntorno({ PUERTO: '0', SECRETO_SERVICIOS: 'otro', URL_APP: 'no-es-url' }), { clase: 'ok', puerto: 0, secreto: 'otro' });
});
