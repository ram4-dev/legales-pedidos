import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { lanzar, lanzarPermisos, pedir, puertoLibre } from './ayudas.ts';

const SECRETO = 'secreto-arranque-2d7f';
const conSecreto = (env: Record<string, string | undefined>): Record<string, string | undefined> => ({ SECRETO_SERVICIOS: SECRETO, ...env });

test('#33: app arranca con PUERTO y SECRETO_SERVICIOS, imprime una sola línea exacta y escucha solo en 127.0.0.1', async () => {
  const puerto = await puertoLibre();
  const permisos = await lanzarPermisos(SECRETO);
  const p = lanzar(conSecreto({ PUERTO: String(puerto), URL_PERMISOS: `http://127.0.0.1:${permisos.puerto}` }));
  try {
    assert.equal(await p.linea, `app escuchando en http://127.0.0.1:${puerto}\n`);
    assert.equal((await pedir(puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto, '[]');
  } finally {
    await permisos.terminar();
    const salida = await p.terminar();
    assert.equal(salida.stdout, `app escuchando en http://127.0.0.1:${puerto}\n`);
  }
});

test('#33: sin PUERTO usa 8023 (o falla con la línea fija si está ocupado)', async () => {
  const p = lanzar(conSecreto({ PUERTO: undefined }));
  const linea = await p.linea;
  const salida = await p.terminar();
  if (linea === '') assert.match(salida.stderr, /^app: no se pudo escuchar en el puerto 8023\n/);
  else assert.equal(linea, 'app escuchando en http://127.0.0.1:8023\n');
});

const invalidos: [string, Record<string, string | undefined>, string][] = [
  ...['abc', '70000', '', '-1', '1e3', '80 '].map((v): [string, Record<string, string | undefined>, string] => [`PUERTO «${v}»`, conSecreto({ PUERTO: v }), 'app: PUERTO inválido']),
  ...['no-es-url', 'ftp://127.0.0.1:8022', 'http://otra.empresa.test:8022', 'http://127.0.0.1:8022/base', 'http://u:p@127.0.0.1:8022', 'http://127.0.0.1:8022?x=1', '']
    .map((v): [string, Record<string, string | undefined>, string] => [`URL_PERMISOS «${v}»`, conSecreto({ PUERTO: '0', URL_PERMISOS: v }), 'app: URL_PERMISOS inválida']),
  ['sin SECRETO_SERVICIOS', { PUERTO: '0', SECRETO_SERVICIOS: '' }, 'app: falta SECRETO_SERVICIOS'],
  ['SECRETO_SERVICIOS con espacio', { PUERTO: '0', SECRETO_SERVICIOS: 'con espacio' }, 'app: SECRETO_SERVICIOS inválido'],
];
for (const [nombre, env, linea] of invalidos) {
  test(`#33: ${nombre} termina con código 1 y la línea fija, sin el valor y sin escuchar`, async () => {
    const salida = await lanzar(env).terminar(false);
    assert.equal(salida.codigo, 1);
    assert.equal(salida.stdout, '');
    assert.equal(salida.stderr, `${linea}\n`);
  });
}

test('#33: si el puerto está ocupado termina con código 1 y la línea fija', async () => {
  const ocupado = createServer();
  await new Promise<void>((r) => ocupado.listen(0, '127.0.0.1', r));
  const { port } = ocupado.address() as AddressInfo;
  try {
    const salida = await lanzar(conSecreto({ PUERTO: String(port) })).terminar(false);
    assert.equal(salida.codigo, 1);
    assert.equal(salida.stdout, '');
    assert.equal(salida.stderr, `app: no se pudo escuchar en el puerto ${port}\n`);
  } finally { await new Promise<void>((r) => ocupado.close(() => r())); }
});

test('CA-F2: al reiniciar app no queda ningún pedido y no hay *.sqlite ni *.db nuevos en el repo', async () => {
  const raiz = new URL('../../../', import.meta.url);
  const bases = (): string[] => readdirSync(raiz, { recursive: true, encoding: 'utf8' })
    .filter((n) => !n.split('/').includes('node_modules') && !n.startsWith('.git/') && /\.(sqlite|db)(-[a-z]+)?$/.test(n));
  const antes = bases();
  const p1 = await puertoLibre();
  // «Mis pedidos» lo decide la API de permisos: con ella arriba (real), laura ve su pedido.
  const pp = await puertoLibre();
  const a = lanzar(conSecreto({ PUERTO: String(p1), URL_PERMISOS: `http://127.0.0.1:${pp}` }));
  await a.linea;
  const permisos = await lanzarPermisos(SECRETO, pp);
  const r = await pedir(p1, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'laura', cuerpo: { canal: 'chat', cuerpo: 'Necesito un NDA' } });
  assert.equal(r.status, 200);
  assert.equal((await pedir(p1, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto, '["P-0001"]');
  await a.terminar();
  await permisos.terminar();
  const p2 = await puertoLibre();
  const permisos2 = await lanzarPermisos(SECRETO);
  const b = lanzar(conSecreto({ PUERTO: String(p2), URL_PERMISOS: `http://127.0.0.1:${permisos2.puerto}` }));
  try {
    await b.linea;
    assert.equal((await pedir(p2, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto, '[]');
    assert.equal((await pedir(p2, { ruta: '/api/simulador/enviados', xUser: 'laura' })).texto, '[]');
  } finally { await b.terminar(); await permisos2.terminar(); }
  assert.deepEqual(bases(), antes);
});
