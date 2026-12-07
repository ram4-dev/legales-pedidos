import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { connect } from 'node:net';
import type { ServerResponse } from 'node:http';
import { levantar, pedir, puertoLibre, servicioFalso } from './ayudas.ts';
import type { Falso, Recibido } from './ayudas.ts';

const CUERPO_502 = '{"error":"servicio no disponible"}';
const BINARIO = randomBytes(4096);

// app y permisos falsos que contestan con su nombre; /bin devuelve bytes con cabeceras de descarga.
async function conFalsos<T>(f: (puerto: number, app: Falso, permisos: Falso, avisos: string[]) => Promise<T>): Promise<T> {
  const responder = (nombre: string) => (r: Recibido, res: ServerResponse): void => {
    if (r.ruta.includes('/bin')) {
      res.writeHead(200, {
        'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="contrato-ñ.bin"',
        'content-length': String(BINARIO.length), 'x-content-type-options': 'nosniff', 'cache-control': 'no-store',
      });
      res.end(BINARIO);
      return;
    }
    res.setHeader('x-servicio', nombre);
    res.setHeader('set-cookie', ['a=1', 'b=2']);
    res.writeHead(r.ruta.includes('falta') ? 404 : 207, { 'content-type': 'application/json; charset=utf-8', connection: 'keep-alive' });
    res.end(JSON.stringify({ servicio: nombre, metodo: r.metodo }));
  };
  const app = await servicioFalso(responder('app'));
  const permisos = await servicioFalso(responder('permisos'));
  const s = await levantar(app.url, permisos.url);
  try {
    return await f(s.puerto, app, permisos, s.avisos);
  } finally { await s.cerrar(); await app.cerrar(); await permisos.cerrar(); }
}

const xUsers = (crudas: readonly string[]): string[] => crudas.flatMap((v, i) => (i % 2 === 0 && v.toLowerCase() === 'x-user' ? [crudas[i + 1] ?? ''] : []));

test('#33: /api/* va a app y /pedidos/* a permisos con método, ruta cruda, query y cada copia de X-User; vuelven status, cabeceras y cuerpo', async () => {
  await conFalsos(async (puerto, app, permisos, avisos) => {
    const r = await pedir(puerto, { ruta: '/api/auditoria?pedidoId=P-0001&x=%2e%2e', xUser: ['irene', 'laura'] });
    assert.equal(r.status, 207);
    assert.equal(r.texto, '{"servicio":"app","metodo":"GET"}');
    assert.equal(r.cabeceras['x-servicio'], 'app');
    assert.deepEqual(r.cabeceras['set-cookie'], ['a=1', 'b=2']);
    assert.equal(r.cabeceras['content-type'], 'application/json; charset=utf-8');
    assert.deepEqual(app.recibidos.map((x) => [x.metodo, x.ruta, xUsers(x.crudas)]), [['GET', '/api/auditoria?pedidoId=P-0001&x=%2e%2e', ['irene', 'laura']]]);

    const e = await pedir(puerto, { ruta: '/pedidos/P-0001/estado', xUser: 'laura' });
    assert.equal(JSON.parse(e.texto).servicio, 'permisos');
    const f = await pedir(puerto, { ruta: '/pedidos/falta', xUser: 'beto' });
    assert.equal(f.status, 404, 'un 404 del servicio vuelve tal cual');
    assert.deepEqual(permisos.recibidos.map((x) => [x.ruta, xUsers(x.crudas)]), [['/pedidos/P-0001/estado', ['laura']], ['/pedidos/falta', ['beto']]]);
    assert.equal(app.recibidos.length, 1);
    assert.deepEqual(avisos, []);
  });
});

test('#33: la ruta viaja sin normalizar: .., %2e y barras dobles llegan iguales al servicio del prefijo', async () => {
  await conFalsos(async (puerto, app, permisos) => {
    for (const ruta of ['/api/../pedidos/P-0001', '/api/%2e%2e/x', '/api//doble']) await pedir(puerto, { ruta, xUser: 'laura' });
    await pedir(puerto, { ruta: '/pedidos/../api/usuarios', xUser: 'laura' });
    assert.deepEqual(app.recibidos.map((x) => x.ruta), ['/api/../pedidos/P-0001', '/api/%2e%2e/x', '/api//doble']);
    assert.deepEqual(permisos.recibidos.map((x) => x.ruta), ['/pedidos/../api/usuarios']);
  });
});

test('#33: el cuerpo y su content-type llegan iguales; sin X-User no se inventa ninguno; otras cabeceras del navegador no pasan', async () => {
  await conFalsos(async (puerto, app) => {
    const cuerpo = { canal: 'chat', cuerpo: 'Necesito un NDA ñ', adjuntos: [{ nombre: 'a.txt', base64: BINARIO.toString('base64') }] };
    const r = await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', cuerpo });
    assert.equal(JSON.parse(r.texto).metodo, 'POST');
    const recibido = app.recibidos[0];
    assert.ok(recibido !== undefined);
    assert.equal(recibido.cuerpo.toString('utf8'), JSON.stringify(cuerpo));
    const nombres = recibido.crudas.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase());
    assert.ok(nombres.includes('content-type') && nombres.includes('content-length'));
    assert.deepEqual(xUsers(recibido.crudas), []);
    await new Promise<void>((resolver, rechazar) => {
      const req = request({ host: '127.0.0.1', port: puerto, path: '/api/x', headers: { cookie: 'sesion=1', authorization: 'Bearer y', 'x-otra': 'z' } }, (res) => { res.resume(); res.on('end', resolver); });
      req.on('error', rechazar);
      req.end();
    });
    const otras = app.recibidos[1]?.crudas.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase()) ?? [];
    for (const n of ['cookie', 'authorization', 'x-otra']) assert.ok(!otras.includes(n), n);
  });
});

test('#33: una descarga binaria vuelve byte a byte con sus cabeceras', async () => {
  await conFalsos(async (puerto) => {
    const r = await pedir(puerto, { ruta: '/api/adjuntos/P-0001/0/bin', xUser: 'carla' });
    assert.equal(r.status, 200);
    assert.ok(r.cuerpo.equals(BINARIO));
    assert.equal(r.cabeceras['content-type'], 'application/octet-stream');
    assert.equal(r.cabeceras['content-disposition'], 'attachment; filename="contrato-ñ.bin"');
    assert.equal(r.cabeceras['content-length'], String(BINARIO.length));
    assert.equal(r.cabeceras['x-content-type-options'], 'nosniff');
  });
});

test('#33: si un servicio no acepta la conexión, 502 fijo sin detalles y una línea fija por servicio', async () => {
  const cerrado = `http://127.0.0.1:${await puertoLibre()}`;
  const s = await levantar(cerrado, cerrado);
  try {
    for (const ruta of ['/api/usuarios', '/pedidos/P-0001/estado']) {
      const r = await pedir(s.puerto, { ruta, xUser: 'laura' });
      assert.equal(r.status, 502, ruta);
      assert.equal(r.texto, CUERPO_502);
      assert.equal(r.cabeceras['content-type'], 'application/json; charset=utf-8');
      assert.equal(r.cabeceras['cache-control'], 'no-store');
    }
    assert.deepEqual(s.avisos, ['front: app no responde', 'front: permisos no responde']);
  } finally { await s.cerrar(); }
});

test('#33: si el servicio no manda cabeceras a tiempo, el mismo 502; si corta a mitad del cuerpo, se corta la respuesta', async () => {
  const colgado = await servicioFalso((r, res) => {
    if (r.ruta === '/api/cortado') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '1000' });
      res.write(Buffer.alloc(10));
      setTimeout(() => { res.destroy(); }, 20);
    }
  });
  const s = await levantar(colgado.url, colgado.url, 200);
  try {
    const r = await pedir(s.puerto, { ruta: '/api/lento', xUser: 'laura' });
    assert.equal(r.status, 502);
    assert.equal(r.texto, CUERPO_502);
    assert.deepEqual(s.avisos, ['front: app no responde']);
    await assert.rejects(pedir(s.puerto, { ruta: '/api/cortado', xUser: 'laura' }));
  } finally { await s.cerrar(); await colgado.cerrar(); }
});

test('#33: si el cliente corta a mitad del cuerpo, el front no escribe ninguna línea ni culpa al servicio', async () => {
  const llego = Promise.withResolvers<void>();
  const app = await servicioFalso((_r, res) => { res.end('{}'); });
  const s = await levantar(app.url, app.url, 200);
  try {
    const sock = connect(s.puerto, '127.0.0.1');
    sock.on('error', () => {});
    sock.write('POST /api/simulador/mensajes HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ncontent-length: 100\r\n\r\nabc', () => { llego.resolve(); });
    await llego.promise;
    await new Promise((r) => setTimeout(r, 50));
    sock.destroy();
    await new Promise((r) => setTimeout(r, 400));   // más que el tiempo del proxy
    assert.deepEqual(s.avisos, []);
    assert.equal((await pedir(s.puerto, { ruta: '/api/x', xUser: 'laura' })).status, 200, 'el front sigue atendiendo');
  } finally { await s.cerrar(); await app.cerrar(); }
});

test('#33: un cuerpo chunked llega enmarcado al servicio aunque el método sea GET: ningún pedido de más se cuela', async () => {
  const contrabando = 'GET /api/x-smuggled HTTP/1.1\r\nhost: x\r\nx-user: carla\r\n\r\n';
  const app = await servicioFalso((_r, res) => { res.end('{}'); });
  const s = await levantar(app.url, app.url);
  try {
    for (const metodo of ['GET', 'POST']) {
      const sock = connect(s.puerto, '127.0.0.1');
      const respuesta = Promise.withResolvers<string>();
      let texto = '';
      sock.on('data', (t: Buffer) => { texto += t.toString('latin1'); if (texto.includes('\r\n\r\n')) respuesta.resolve(texto); });
      sock.on('error', respuesta.reject);
      sock.write(`${metodo} /api/usuarios HTTP/1.1\r\nhost: x\r\nx-user: laura\r\ntransfer-encoding: chunked\r\n\r\n${contrabando.length.toString(16)}\r\n${contrabando}\r\n0\r\n\r\n`);
      assert.match(await respuesta.promise, /^HTTP\/1\.1 200 /);
      sock.destroy();
    }
    await new Promise((r) => setTimeout(r, 100));   // si algo se coló, ya llegó
    assert.deepEqual(app.recibidos.map((x) => [x.metodo, x.ruta, xUsers(x.crudas), x.cuerpo.toString('latin1')]), [
      ['GET', '/api/usuarios', ['laura'], contrabando],
      ['POST', '/api/usuarios', ['laura'], contrabando],
    ]);
  } finally { await s.cerrar(); await app.cerrar(); }
});
