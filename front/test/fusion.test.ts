import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, json, levantar, mandar, pedir, tablero } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
const T_DUP_1 = { canal: 'correo', asunto: 'NDA Beta SRL', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion' };
const T_DUP_2 = { canal: 'chat', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' };

const misPedidos = async (puerto: number, u: string): Promise<string[]> => JSON.parse((await pedir(puerto, { ruta: '/api/mis-pedidos', xUser: u })).texto) as string[];
async function auditoria(puerto: number, pedidoId?: string): Promise<{ accion: string; origen: string }[]> {
  const ruta = pedidoId === undefined ? '/api/auditoria' : `/api/auditoria?pedidoId=${pedidoId}`;
  return JSON.parse((await pedir(puerto, { ruta, xUser: 'irene' })).texto) as { accion: string; origen: string }[];
}

test('CA-F30: (a) Beto menciona el ID de Laura en un texto: pedido nuevo de Beto, Laura intacta y 404 para Beto sobre el de Laura', async () => {
  const s = await levantar();
  try {
    const laura = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    const id = laura.json['pedidoId'] ?? '';
    const beto = await mandar(s.puerto, 'beto', { canal: 'chat', cuerpo: `Consulta sobre ${id}, como va?` });
    assert.equal(beto.status, 200);
    assert.notEqual(beto.json['pedidoId'], id);
    assert.deepEqual(await misPedidos(s.puerto, 'beto'), [beto.json['pedidoId']]);
    assert.deepEqual(await misPedidos(s.puerto, 'laura'), [id]);
    assert.equal((await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'beto' })).status, 404);
    assert.equal((await pedir(s.puerto, { ruta: `/pedidos/${id}`, xUser: 'beto' })).status, 404);
    assert.ok(!(await auditoria(s.puerto, id)).some((e) => e.accion === 'solicitante_agregado' || e.accion === 'mensaje_asociado'));
  } finally { await s.cerrar(); }
});

test('CA-F30: (b) respondeA ajeno e inexistente: 404 idéntico, nada se procesa y los solicitantes no cambian', async () => {
  const s = await levantar();
  try {
    const laura = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    const antes = await auditoria(s.puerto);
    const ajeno = await mandar(s.puerto, 'beto', { canal: 'chat', cuerpo: T_RESP, respondeA: laura.json['mensaje'] });
    const inexistente = await mandar(s.puerto, 'beto', { canal: 'chat', cuerpo: T_RESP, respondeA: 'm-77' });
    assert.equal(ajeno.status, 404);
    assert.equal(ajeno.texto, NO_ENCONTRADO);
    assert.equal(inexistente.status, 404);
    assert.equal(inexistente.texto, ajeno.texto);
    assert.deepEqual(ajeno.cabeceras['content-length'], inexistente.cabeceras['content-length']);
    assert.deepEqual(await auditoria(s.puerto), antes);
    assert.deepEqual(await misPedidos(s.puerto, 'beto'), []);
    // Laura no recibió datos de Beto: su pedido sigue incompleto.
    assert.equal(json(await pedir(s.puerto, { ruta: `/pedidos/${laura.json['pedidoId']}/estado`, xUser: 'laura' }))['estado'], 'incompleto');
  } finally { await s.cerrar(); }
});

test('CA-F30: (c) Ana con T-DUP-1 después de Diego queda de segunda solicitante y ve 4 claves; Sofía recibe 404', async () => {
  const s = await levantar();
  try {
    const diego = await mandar(s.puerto, 'diego', T_DUP_1);
    const ana = await mandar(s.puerto, 'ana', T_DUP_1);
    const id = diego.json['pedidoId'] ?? '';
    assert.equal(ana.json['pedidoId'], id);
    for (const ruta of [`/pedidos/${id}/estado`, `/pedidos/${id}`]) {
      const r = await pedir(s.puerto, { ruta, xUser: 'ana' });
      assert.equal(r.status, 200, ruta);
      assert.deepEqual(Object.keys(json(r)).sort(), ['estado', 'falta', 'id', 'responsable']);
      assert.doesNotMatch(r.texto, /Beta/);
      assert.equal((await pedir(s.puerto, { ruta, xUser: 'sofia' })).status, 404, ruta);
    }
    assert.deepEqual(await misPedidos(s.puerto, 'diego'), [id]);
    assert.deepEqual(await misPedidos(s.puerto, 'ana'), [id]);
    assert.deepEqual(await misPedidos(s.puerto, 'sofia'), []);
    assert.ok((await auditoria(s.puerto, id)).some((e) => e.accion === 'solicitante_agregado'));
  } finally { await s.cerrar(); }
});

test('CA-F29: (d) Diego con T-DUP-1 y T-DUP-2 tiene un solo ID, una fila, una sola vez en el tablero y mensaje_asociado', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'diego', T_DUP_1);
    const b = await mandar(s.puerto, 'diego', T_DUP_2);
    assert.equal(a.json['pedidoId'], b.json['pedidoId']);
    assert.notEqual(a.json['mensaje'], b.json['mensaje']);
    assert.deepEqual(await misPedidos(s.puerto, 'diego'), [a.json['pedidoId']]);
    const t = await tablero(s.puerto, 'carla');
    assert.equal(Object.values(t.colas).flat().length + t.incompletos.length, 1);
    assert.ok((await auditoria(s.puerto, a.json['pedidoId'])).some((e) => e.accion === 'mensaje_asociado'));
  } finally { await s.cerrar(); }
});
