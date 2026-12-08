import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readEnv } from '../src/env.ts';

const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const error = (env: Record<string, string | undefined>): string => {
  const r = readEnv(env);
  assert.equal(r.kind, 'error', JSON.stringify(env));
  return r.kind === 'error' ? r.message : '';
};

test('CA-H14: sin entorno válido, leerEntorno da el mensaje fijo en el orden PUERTO, SECRETO_SERVICIOS y sin repetir el valor', () => {
  for (const p of ['abc', '65536', '-1', '']) {
    assert.equal(error({ SERVICES_SECRET: 's', PORT: p }), 'permissions-api: invalid PORT', p);
    assert.equal(error({ PORT: p }), 'permissions-api: invalid PORT', p);
  }
  assert.equal(error({}), 'permissions-api: missing SERVICES_SECRET');
  assert.equal(error({ SERVICES_SECRET: '' }), 'permissions-api: missing SERVICES_SECRET');
  for (const s of [' s', 's ', 'a b', '\t', 'sécreto', 'ñ', 's\n', '\u0000x', '日本']) {
    const m = error({ SERVICES_SECRET: s });
    assert.equal(m, 'permissions-api: invalid SERVICES_SECRET', JSON.stringify(s));
    assert.ok(!m.includes(s), JSON.stringify(s));
  }
  assert.equal(error({ PORT: 'abc', SERVICES_SECRET: ' s' }), 'permissions-api: invalid PORT');
});

test('CA-H14: node src/main.ts sin entorno válido termina con código 1, stdout vacío y la línea fija', () => {
  const cases: readonly (readonly [Record<string, string>, string])[] = [
    [{ PORT: 'abc' }, 'permissions-api: invalid PORT'],
    [{}, 'permissions-api: missing SERVICES_SECRET'],
    [{ SERVICES_SECRET: ' s ' }, 'permissions-api: invalid SERVICES_SECRET'],
  ];
  for (const [extra, expected] of cases) {
    const env: Record<string, string | undefined> = { ...process.env };
    delete env['SERVICES_SECRET'];
    delete env['PORT'];
    const r = spawnSync(process.execPath, [MAIN], { env: { ...env, ...extra }, encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 1, expected);
    assert.equal(r.stdout, '', expected);
    assert.equal(r.stderr.trim(), expected);
  }
});

test('CA-H15: con cualquier secreto ASCII imprimible arranca en 8022 por defecto; APP_URL ya no se pide ni se lee', () => {
  assert.deepEqual(readEnv({ SERVICES_SECRET: 's' }), { kind: 'ok', port: 8022, secret: 's' });
  assert.deepEqual(readEnv({ PORT: '0', SERVICES_SECRET: 'other', APP_URL: 'no-es-url' }), { kind: 'ok', port: 0, secret: 'other' });
});
