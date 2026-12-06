import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearRepositorioEnMemoria, huellaDocumento } from '../../src/gestor/documentos.ts';

const texto = (s: string): Uint8Array => new TextEncoder().encode(s);
const reloj = (): (() => string) => {
  let i = 0;
  return () => new Date(Date.UTC(2026, 11, 1, 9, 0, i++)).toISOString();
};

test('CA-T19: el repositorio numera por pedido, calcula sha256 y bytes y fecha con el reloj', async () => {
  assert.deepEqual(huellaDocumento(texto('abc')), {
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', bytes: 3,
  });
  const repo = crearRepositorioEnMemoria(reloj());
  assert.equal(await repo.vigente('P-0001'), undefined);
  assert.deepEqual(await repo.historial('P-0001'), []);
  assert.equal(await repo.contenido('P-0001', 1), undefined);

  const a = await repo.subirVersion({ requestId: 'r1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') });
  assert.equal(a.clase, 'subida');
  if (a.clase !== 'subida') return;
  assert.deepEqual(a.version, {
    pedidoId: 'P-0001', version: 1, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', bytes: 3,
    subidoPor: 'carla', en: '2026-12-01T09:00:00.000Z', link: 'interno:documentos/P-0001/v1',
  });
  assert.ok(Object.isFrozen(a.version));
  const b = await repo.subirVersion({ requestId: 'r2', pedidoId: 'P-0001', por: 'carla', contenido: texto('abcd') });
  const c = await repo.subirVersion({ requestId: 'r1', pedidoId: 'P-0002', por: 'julia', contenido: texto('x') });
  assert.equal(b.clase === 'subida' && b.version.version, 2);
  assert.equal(c.clase === 'subida' && c.version.version, 1);
  assert.equal((await repo.vigente('P-0001'))?.version, 2);
  assert.equal((await repo.historial('P-0001')).length, 2);
  assert.deepEqual(await repo.contenido('P-0001', 1), texto('abc'));
  assert.equal(await repo.contenido('P-0001', 3), undefined);
});

test('CA-T19: el repositorio es idempotente por pedido y requestId y rechaza contenido vacío', async () => {
  const repo = crearRepositorioEnMemoria(reloj());
  const base = { requestId: 'r1', pedidoId: 'P-0001', por: 'carla', contenido: texto('abc') };
  const a = await repo.subirVersion(base);
  const b = await repo.subirVersion({ ...base, contenido: texto('abc') });
  assert.equal(a.clase, 'subida');
  assert.equal(b.clase, 'sin_cambio');
  if (a.clase === 'subida' && b.clase === 'sin_cambio') {
    assert.equal(b.motivo, 'repetido');
    assert.deepEqual(b.version, a.version);
  }
  await repo.subirVersion({ ...base, requestId: 'r2', contenido: texto('otro') });
  const rep = await repo.subirVersion(base);
  assert.equal(rep.clase === 'sin_cambio' && rep.version.version, 1, 'devuelve la versión que creó ese requestId');

  assert.deepEqual(await repo.subirVersion({ ...base, contenido: texto('distinto') }), { clase: 'error', error: 'request_id_reusado' });
  assert.deepEqual(await repo.subirVersion({ ...base, por: 'julia' }), { clase: 'error', error: 'request_id_reusado' });
  assert.deepEqual(await repo.subirVersion({ ...base, requestId: 'r9', contenido: new Uint8Array(0) }), { clase: 'error', error: 'contenido_vacio' });
  assert.equal((await repo.historial('P-0001')).length, 2);
  // el mismo requestId en otro pedido es independiente
  assert.equal((await repo.subirVersion({ ...base, pedidoId: 'P-0002', contenido: texto('distinto') })).clase, 'subida');
});

test('CA-T19: el repositorio copia los bytes al guardar y al devolver', async () => {
  const repo = crearRepositorioEnMemoria(reloj());
  const entrada = texto('abc');
  await repo.subirVersion({ requestId: 'r1', pedidoId: 'P-0001', por: 'carla', contenido: entrada });
  entrada[0] = 0;
  assert.deepEqual(await repo.contenido('P-0001', 1), texto('abc'));
  const salida = await repo.contenido('P-0001', 1);
  salida?.fill(9);
  assert.deepEqual(await repo.contenido('P-0001', 1), texto('abc'));
  const hist = await repo.historial('P-0001');
  (hist as unknown[]).length = 0;
  assert.equal((await repo.historial('P-0001')).length, 1);
});
