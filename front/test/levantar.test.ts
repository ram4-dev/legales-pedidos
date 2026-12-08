import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer as crearServidorHttp } from 'node:http';
import { connect, createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanzar, pedir, puertoLibre } from './ayudas.ts';

const LEVANTAR = 'levantar.ts';

// true si algo acepta conexiones en host:puerto.
const escucha = (host: string, puerto: number): Promise<boolean> => new Promise((resolver) => {
  const s = connect({ host, port: puerto });
  s.once('connect', () => { s.destroy(); resolver(true); });
  s.once('error', () => { resolver(false); });
});
const ipExterna = Object.values(networkInterfaces()).flat().find((i) => i !== undefined && i.family === 'IPv4' && !i.internal)?.address;

test('#33: un comando levanta app, permisos y front; el navegador ve las mismas rutas por el front y los tres escuchan solo en 127.0.0.1', async () => {
  const [front, app, permisos] = [await puertoLibre(), await puertoLibre(), await puertoLibre()];
  const p = lanzar(LEVANTAR, { PUERTO: String(front), PUERTO_APP: String(app), PUERTO_PERMISOS: String(permisos), SECRETO_SERVICIOS: undefined });
  let terminado = false;
  try {
    const salida = await p.lineas(3);
    assert.deepEqual(salida.split('\n').filter((l) => l !== '').sort(), [
      `api-permisos escuchando en http://127.0.0.1:${permisos}`, `app escuchando en http://127.0.0.1:${app}`, `front escuchando en http://127.0.0.1:${front}`,
    ]);
    assert.match(salida, new RegExp(`front escuchando en http://127\\.0\\.0\\.1:${front}\\n$`), 'el front arranca último');
    assert.equal((await pedir(front, { ruta: '/' })).status, 200);
    const m = await pedir(front, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'laura', cuerpo: { canal: 'chat', cuerpo: 'Necesito un NDA' } });
    assert.equal(m.texto, '{"pedidoId":"P-0001","mensaje":"m-1"}');
    const estado = await pedir(front, { ruta: '/pedidos/P-0001/estado', xUser: 'laura' });
    assert.equal(estado.texto, '{"id":"P-0001","estado":"incompleto","responsable":null,"falta":["contraparte","proposito"]}');
    assert.equal((await pedir(front, { ruta: '/pedidos/P-0001/estado', xUser: 'beto' })).status, 404);
    const auditoria = JSON.parse((await pedir(front, { ruta: '/api/auditoria?pedidoId=P-0001', xUser: 'irene' })).texto) as { origen: string; accion: string }[];
    assert.deepEqual(auditoria.filter((e) => e.origen === 'permisos').map((e) => e.accion), ['acceso_permitido', 'acceso_denegado']);
    if (ipExterna !== undefined) for (const puerto of [front, app, permisos]) assert.equal(await escucha(ipExterna, puerto), false, `${ipExterna}:${puerto}`);
    const fin = await p.terminar('SIGTERM');
    terminado = true;
    assert.equal(fin.codigo, 0);
    assert.equal(fin.stdout.split('\n').filter((l) => l !== '').length, 3);
    assert.doesNotMatch(fin.stdout + fin.stderr, /[0-9a-f]{64}/, 'el secreto generado no se imprime');
    for (const puerto of [front, app, permisos]) assert.equal(await escucha('127.0.0.1', puerto), false, `sigue escuchando ${puerto}`);
  } finally { if (!terminado) await p.terminar(); }
});

test('#33: si un servicio termina, levantar baja a los demás y sale con código 1 y la línea fija', async () => {
  const ocupado = createServer();
  await new Promise<void>((r) => ocupado.listen(0, '127.0.0.1', r));
  const app = (ocupado.address() as AddressInfo).port;
  const [front, permisos] = [await puertoLibre(), await puertoLibre()];
  try {
    const fin = await lanzar(LEVANTAR, { PUERTO: String(front), PUERTO_APP: String(app), PUERTO_PERMISOS: String(permisos) }).terminar(null);
    assert.equal(fin.codigo, 1);
    assert.match(fin.stderr, /^app: no se pudo escuchar en el puerto \d+\nlevantar: terminó app\n$/);
    assert.doesNotMatch(fin.stdout, /front escuchando/);
    assert.equal(await escucha('127.0.0.1', permisos), false);
    assert.equal(await escucha('127.0.0.1', front), false);
  } finally { await new Promise<void>((r) => ocupado.close(() => r())); }
});

test('#33: levantar funciona desde una carpeta con espacio y ñ en la ruta', async () => {
  const raiz = fileURLToPath(new URL('../../', import.meta.url));
  const copia = mkdtempSync(join(tmpdir(), 'ruta con espacio ñ '));
  for (const pieza of ['app', 'api-permisos', 'front']) {
    for (const parte of ['src', 'package.json']) cpSync(join(raiz, pieza, parte), join(copia, pieza, parte), { recursive: true });
    symlinkSync(join(raiz, pieza, 'node_modules'), join(copia, pieza, 'node_modules'));
  }
  cpSync(join(raiz, 'contrato', 'src'), join(copia, 'contrato', 'src'), { recursive: true });
  cpSync(join(raiz, 'contrato', 'package.json'), join(copia, 'contrato', 'package.json'));
  cpSync(join(raiz, 'front', 'publico'), join(copia, 'front', 'publico'), { recursive: true });
  const [front, app, permisos] = [await puertoLibre(), await puertoLibre(), await puertoLibre()];
  const p = lanzar(join(copia, 'front', 'src', LEVANTAR), { PUERTO: String(front), PUERTO_APP: String(app), PUERTO_PERMISOS: String(permisos), URL_APP: undefined, URL_PERMISOS: undefined });
  try {
    assert.match(await p.lineas(3), new RegExp(`front escuchando en http://127\\.0\\.0\\.1:${front}\\n$`));
    assert.equal((await pedir(front, { ruta: '/' })).status, 200);
    assert.equal((await pedir(front, { ruta: '/api/usuarios' })).status, 200);
  } finally {
    await p.terminar();
    rmSync(copia, { recursive: true, force: true });
  }
});

test('#33: levantar le pasa al front URL_APP cuando viene en el entorno: /api/* y /pedidos/* van ahí', async () => {
  const falso = crearServidorHttp((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ falso: req.url })); });
  await new Promise<void>((r) => falso.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(falso.address() as AddressInfo).port}`;
  const [front, app, permisos] = [await puertoLibre(), await puertoLibre(), await puertoLibre()];
  const p = lanzar(LEVANTAR, { PUERTO: String(front), PUERTO_APP: String(app), PUERTO_PERMISOS: String(permisos), URL_APP: url, URL_PERMISOS: url });
  try {
    await p.lineas(3);
    assert.equal((await pedir(front, { ruta: '/api/usuarios' })).texto, '{"falso":"/api/usuarios"}');
    assert.equal((await pedir(front, { ruta: '/pedidos/P-0001/estado', xUser: 'laura' })).texto, '{"falso":"/pedidos/P-0001/estado"}');
  } finally {
    await p.terminar();
    await new Promise<void>((r) => falso.close(() => r()));
  }
});
