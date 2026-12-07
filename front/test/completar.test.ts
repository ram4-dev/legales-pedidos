import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, accion, json, levantar, mandar, pedir } from './ayudas.ts';
import type { Respuesta } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';

const completar = (puerto: number, usuario: string, id: string, campos: unknown): Promise<Respuesta> =>
  pedir(puerto, { metodo: 'POST', ruta: `/api/pedidos/${id}/completar`, xUser: usuario, cuerpo: { campos } });
const estado = async (puerto: number, usuario: string, id: string): Promise<Record<string, unknown>> =>
  json(await pedir(puerto, { ruta: `/pedidos/${id}/estado`, xUser: usuario }));

test('completar: el solicitante completa de a un dato y el pedido entra a su cola con el mismo ID', async () => {
  const s = await levantar();
  try {
    const id = (await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'] ?? '';
    assert.deepEqual((await estado(s.puerto, 'laura', id))['falta'], ['contraparte', 'proposito']);

    const uno = await completar(s.puerto, 'laura', id, { contraparte: 'Acme SA' });
    assert.equal(uno.status, 200);
    assert.deepEqual(json(uno), { pedidoId: id, mensaje: 'm-2', falta: ['proposito'] });

    const dos = await completar(s.puerto, 'laura', id, { proposito: 'evaluar una integración' });
    assert.equal(dos.status, 200);
    assert.deepEqual(json(dos)['falta'], []);
    const e = await estado(s.puerto, 'laura', id);
    assert.equal(e['estado'], 'en_plantilla');
    assert.deepEqual(e['falta'], []);
    // Queda como un mensaje más del solicitante en el hilo del pedido.
    const enviados = JSON.parse((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'laura' })).texto) as { pedidoId: string }[];
    assert.deepEqual(enviados.map((x) => x.pedidoId), [id, id, id]);
  } finally { await s.cerrar(); }
});

test('completar: el tipo se elige de una lista y reclasifica un pedido sin tipo', async () => {
  const s = await levantar();
  try {
    const id = (await mandar(s.puerto, 'ana', { canal: 'correo', asunto: 'Consulta', cuerpo: 'Hola, necesito ayuda con un contrato' })).json['pedidoId'] ?? '';
    assert.deepEqual((await estado(s.puerto, 'ana', id))['falta'], ['tipo']);
    assert.equal((await completar(s.puerto, 'ana', id, { tipo: 'otro' })).status, 400);
    const r = await completar(s.puerto, 'ana', id, { tipo: 'proveedor' });
    assert.equal(r.status, 200);
    assert.deepEqual(json(r)['falta'], ['contraparte', 'proposito', 'objeto_servicio', 'plazo']);
    const fin = await completar(s.puerto, 'ana', id, { contraparte: 'Beta SRL', proposito: 'mantener las oficinas', objeto_servicio: 'limpieza de oficinas', plazo: '12 meses' });
    assert.deepEqual(json(fin)['falta'], []);
    assert.equal((await estado(s.puerto, 'ana', id))['estado'], 'en_redaccion');
  } finally { await s.cerrar(); }
});

test('completar: un salto de línea en un valor no agrega otro campo', async () => {
  const s = await levantar();
  try {
    const id = (await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'] ?? '';
    const r = await completar(s.puerto, 'laura', id, { contraparte: 'Acme SA\nPropósito: inyectado por la contraparte' });
    assert.equal(r.status, 200);
    assert.deepEqual(json(r)['falta'], ['proposito']);
  } finally { await s.cerrar(); }
});

test('completar: otro usuario, admin, Legales o un ID inexistente reciben el 404 único', async () => {
  const s = await levantar();
  try {
    const id = (await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'] ?? '';
    for (const u of ['beto', 'diego', 'irene', 'carla']) {
      const r = await completar(s.puerto, u, id, { contraparte: 'Acme SA' });
      assert.equal(r.status, 404, u);
      assert.equal(r.texto, NO_ENCONTRADO, u);
    }
    assert.equal((await completar(s.puerto, 'laura', 'P-9999', { contraparte: 'Acme SA' })).status, 404);
    assert.equal((await pedir(s.puerto, { metodo: 'POST', ruta: `/api/pedidos/${id}/completar`, cuerpo: { campos: {} } })).status, 404);
    assert.deepEqual((await estado(s.puerto, 'laura', id))['falta'], ['contraparte', 'proposito']);
  } finally { await s.cerrar(); }
});

test('completar: cuerpo inválido da 400, nada para completar da sin_datos y un pedido que ya no está incompleto da 409', async () => {
  const s = await levantar();
  try {
    const id = (await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'] ?? '';
    for (const campos of [null, [], 'x', { otro: 'a' }, { contraparte: 3 }, { contraparte: 'x'.repeat(201) }]) {
      const r = await completar(s.puerto, 'laura', id, campos);
      assert.equal(r.status, 400, JSON.stringify(campos));
      assert.equal(json(r)['error'], 'json_invalido');
    }
    for (const campos of [{}, { contraparte: '   ' }, { plazo: '12 meses' }]) {
      const r = await completar(s.puerto, 'laura', id, campos);
      assert.equal(r.status, 400, JSON.stringify(campos));
      assert.equal(json(r)['error'], 'sin_datos');
    }
    await completar(s.puerto, 'laura', id, { contraparte: 'Acme SA', proposito: 'evaluar una integración' });
    assert.equal((await accion(s.puerto, 'carla', 'c-1', 'tomar', id)).status, 200);
    const tarde = await completar(s.puerto, 'laura', id, { contraparte: 'Otra SA' });
    assert.equal(tarde.status, 409);
    assert.equal(json(tarde)['error'], 'transicion_invalida');
  } finally { await s.cerrar(); }
});
