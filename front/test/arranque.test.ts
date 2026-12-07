import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { lanzar, pedir, puertoLibre } from './ayudas.ts';

const MAIN = 'servidor/main.ts';

test('CA-F1: el front arranca con PUERTO, imprime una sola línea exacta, sirve GET / y escucha solo en 127.0.0.1', async () => {
  const puerto = await puertoLibre();
  const p = lanzar(MAIN, { PUERTO: String(puerto), SECRETO_SERVICIOS: undefined });
  try {
    assert.equal(await p.lineas(1), `front escuchando en http://127.0.0.1:${puerto}\n`);
    const r = await pedir(puerto, { ruta: '/' });
    assert.equal(r.status, 200);
    assert.match(r.texto, /<html lang="es">/);
  } finally {
    const salida = await p.terminar();
    assert.equal(salida.stdout, `front escuchando en http://127.0.0.1:${puerto}\n`);
  }
});

test('CA-F1: sin PUERTO usa 8024 en la línea de arranque (o falla con la línea fija si está ocupado)', async () => {
  const p = lanzar(MAIN, { PUERTO: undefined });
  const linea = await p.lineas(1);
  const salida = await p.terminar();
  if (linea === '') assert.match(salida.stderr, /^front: no se pudo escuchar en el puerto 8024\n/);
  else assert.equal(linea, 'front escuchando en http://127.0.0.1:8024\n');
});

test('#33: sin URL_APP ni URL_PERMISOS reenvía a 127.0.0.1:8023 y 127.0.0.1:8022', async () => {
  const puerto = await puertoLibre();
  const p = lanzar(MAIN, { PUERTO: String(puerto), URL_APP: undefined, URL_PERMISOS: undefined });
  try {
    await p.lineas(1);
    // Si esos puertos están libres el front contesta 502; si alguien escucha, contesta ese servicio. Nunca el 404 del front.
    for (const ruta of ['/api/usuarios', '/pedidos/P-0001/estado']) assert.notEqual((await pedir(puerto, { ruta })).texto, '{"error":"no encontrado"}');
  } finally { await p.terminar(); }
});

const invalidos: [string, Record<string, string>, string][] = [
  ...['abc', '70000', '', '-1', '1e3', '80 '].map((v): [string, Record<string, string>, string] => [`PUERTO «${v}»`, { PUERTO: v }, 'front: PUERTO inválido']),
  ...['no-es-url', 'http://otra.empresa.test:8023', 'http://127.0.0.1:8023/api', 'http://u:p@127.0.0.1:8023', 'http://127.0.0.1:8023#x', '']
    .map((v): [string, Record<string, string>, string] => [`URL_APP «${v}»`, { PUERTO: '0', URL_APP: v }, 'front: URL_APP inválida']),
  ...['ftp://127.0.0.1:8022', 'http://127.0.0.1:8022?x=1', '']
    .map((v): [string, Record<string, string>, string] => [`URL_PERMISOS «${v}»`, { PUERTO: '0', URL_PERMISOS: v }, 'front: URL_PERMISOS inválida']),
];
for (const [nombre, env, linea] of invalidos) {
  test(`#33: ${nombre} termina con código 1 y la línea fija, sin el valor y sin escuchar`, async () => {
    const salida = await lanzar(MAIN, env).terminar(null);
    assert.equal(salida.codigo, 1);
    assert.equal(salida.stdout, '');
    assert.equal(salida.stderr, `${linea}\n`);
  });
}

test('CA-F1: si el puerto está ocupado termina con código 1 y la línea fija', async () => {
  const ocupado = createServer();
  await new Promise<void>((r) => ocupado.listen(0, '127.0.0.1', r));
  const { port } = ocupado.address() as AddressInfo;
  try {
    const salida = await lanzar(MAIN, { PUERTO: String(port) }).terminar(null);
    assert.equal(salida.codigo, 1);
    assert.equal(salida.stdout, '');
    assert.equal(salida.stderr, `front: no se pudo escuchar en el puerto ${port}\n`);
  } finally { await new Promise<void>((r) => ocupado.close(() => r())); }
});
