import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, levantar, levantarConPermisos, mandar, pedir } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
const ruta = '/api/simulador/mensajes';

test('CA-F6: Laura manda T-INC por chat y recibe el pedido y m-1; «Enviados» no trae cuerpo ni asunto', async () => {
  const s = await levantar();
  try {
    const r = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { pedidoId: 'P-0001', mensaje: 'm-1' });
    const e = await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'laura' });
    const filas = JSON.parse(e.texto) as Record<string, unknown>[];
    assert.equal(filas.length, 1);
    assert.deepEqual(Object.keys(filas[0] ?? {}).sort(), ['canal', 'en', 'mensaje', 'pedidoId']);
    assert.equal(filas[0]?.['canal'], 'chat');
    assert.doesNotMatch(e.texto, /NDA/);
    const otro = await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'beto' });
    assert.equal(otro.texto, '[]');
  } finally { await s.cerrar(); }
});

test('CA-F6: por correo con asunto y cuerpo también pasa por el Intake', async () => {
  const s = await levantarConPermisos();
  try {
    const r = await mandar(s.puerto, 'laura', { canal: 'correo', asunto: 'NDA Acme', cuerpo: 'Necesito un NDA con Acme SA para evaluar integracion' });
    assert.equal(r.status, 200);
    const est = await pedir(s.permisos, { ruta: `/pedidos/${r.json['pedidoId']}/estado`, xUser: 'laura' });
    assert.equal(est.status, 200);
    assert.deepEqual(JSON.parse(est.texto), { id: 'P-0001', estado: 'en_plantilla', responsable: 'carla', falta: [] });
  } finally { await s.cerrar(); }
});

test('CA-F7: cuerpo vacío o con espacios da 400 cuerpo_vacio y no crea nada', async () => {
  const s = await levantar();
  try {
    for (const cuerpo of ['', '   \n\t']) {
      const r = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo });
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { clase: 'error', error: 'cuerpo_vacio' });
    }
    assert.equal((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto, '[]');
    assert.equal((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'laura' })).texto, '[]');
  } finally { await s.cerrar(); }
});

test('CA-F7: canal inválido y JSON inválido dan 400; más de 16 KiB da 413', async () => {
  const s = await levantar();
  try {
    const canal = await mandar(s.puerto, 'laura', { canal: 'fax', cuerpo: 'hola' });
    assert.equal(canal.status, 400);
    assert.deepEqual(canal.json, { clase: 'error', error: 'canal_invalido' });
    for (const cuerpo of [{ canal: 'chat' }, { canal: 'chat', cuerpo: 5 }, { canal: 'chat', cuerpo: 'x', asunto: 'a'.repeat(201) }, [], 'texto']) {
      const r = await mandar(s.puerto, 'laura', cuerpo as Record<string, unknown>);
      assert.equal(r.status, 400, JSON.stringify(cuerpo));
      assert.deepEqual(r.json, { clase: 'error', error: 'json_invalido' });
    }
    const grande = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: 'x'.repeat(17 * 1024) });
    assert.equal(grande.status, 413);
    assert.deepEqual(grande.json, { clase: 'error', error: 'muy_grande' });
    assert.equal((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto, '[]');
  } finally { await s.cerrar(); }
});

test('CA-F7: un cuerpo que no es JSON da 400 json_invalido', async () => {
  const s = await levantar();
  try {
    const r = await pedir(s.puerto, { metodo: 'POST', ruta, xUser: 'laura', cuerpo: undefined });
    assert.equal(r.status, 400);
    assert.deepEqual(JSON.parse(r.texto), { clase: 'error', error: 'json_invalido' });
  } finally { await s.cerrar(); }
});

test('CA-F7: Irene (admin) no manda mensajes: 404 único y no se crea nada', async () => {
  const s = await levantarConPermisos();
  try {
    const r = await mandar(s.puerto, 'irene', { canal: 'chat', cuerpo: T_INC });
    assert.equal(r.status, 404);
    assert.equal(r.texto, NO_ENCONTRADO);
    assert.equal((await pedir(s.permisos, { ruta: '/pedidos/P-0001/estado', xUser: 'laura' })).status, 404);
  } finally { await s.cerrar(); }
});

test('CA-F8: Laura responde en el hilo y el mensaje se asocia al mismo pedido', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    const b = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    assert.equal(b.status, 200);
    assert.equal(b.json['pedidoId'], a.json['pedidoId']);
    assert.equal(b.json['mensaje'], 'm-2');
  } finally { await s.cerrar(); }
});

test('CA-F8: respondeA ajeno o inexistente da el mismo 404 único y no procesa nada', async () => {
  const s = await levantarConPermisos();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    const antes = (await pedir(s.permisos, { ruta: `/pedidos/${a.json['pedidoId']}/estado`, xUser: 'laura' })).texto;
    const ajeno = await mandar(s.puerto, 'beto', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    const inexistente = await mandar(s.puerto, 'beto', { canal: 'chat', cuerpo: T_RESP, respondeA: 'm-99' });
    for (const r of [ajeno, inexistente]) {
      assert.equal(r.status, 404);
      assert.equal(r.texto, NO_ENCONTRADO);
    }
    assert.equal((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'beto' })).texto, '[]');
    assert.equal((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'beto' })).texto, '[]');
    assert.equal((await pedir(s.permisos, { ruta: `/pedidos/${a.json['pedidoId']}/estado`, xUser: 'laura' })).texto, antes);
    // Laura sigue siendo la única solicitante: el siguiente pedido es el P-0002.
    const c = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: 'Necesito un NDA con Zeta SA para evaluar compras' });
    assert.equal(c.json['pedidoId'], 'P-0002');
  } finally { await s.cerrar(); }
});
