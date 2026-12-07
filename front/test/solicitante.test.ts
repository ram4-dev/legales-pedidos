import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crearManejador } from '../../api-permisos/src/http.ts';
import type { RegistroAccesos } from '../../api-permisos/src/registro.ts';
import { crearCircuito } from '../src/servidor/circuito.ts';
import { USUARIOS } from '../../app/src/contrato/index.ts';
import type { Usuario } from '../../app/src/contrato/index.ts';
import { T_INC, levantar, mandar, pedir, relojFijo } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';

test('CA-F4: X-User se resuelve por id exacto: laura entra; Laura, LAURA, repetido y desconocido dan el 404 único', async () => {
  const s = await levantar();
  try {
    const bien = await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' });
    assert.equal(bien.status, 200);
    assert.equal(bien.texto, '[]');
    for (const xUser of ['Laura', 'LAURA', ['laura', 'laura'], 'laura@empresa.test', 'nadie']) {
      const r = await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser });
      assert.equal(r.status, 404, JSON.stringify(xUser));
      assert.equal(r.texto, NO_ENCONTRADO);
    }
  } finally { await s.cerrar(); }
});

test('CA-F19: mis-pedidos trae solo los propios, ordenados; vacío para Irene, Legales y Beto', async () => {
  const s = await levantar();
  try {
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    await mandar(s.puerto, 'diego', { canal: 'chat', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: 'Necesito un NDA con Zeta SA para evaluar compras' });
    const lista = async (u: string): Promise<unknown> => JSON.parse((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: u })).texto);
    assert.deepEqual(await lista('laura'), ['P-0001', 'P-0003']);
    assert.deepEqual(await lista('diego'), ['P-0002']);
    for (const u of ['irene', 'carla', 'beto', 'sofia']) assert.deepEqual(await lista(u), [], u);
  } finally { await s.cerrar(); }
});

test('CA-F29: Diego con el mismo pedido por correo y por chat tiene un solo ID y una sola fila', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'diego', { canal: 'correo', asunto: 'NDA Beta SRL', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
    const b = await mandar(s.puerto, 'diego', { canal: 'chat', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' });
    assert.equal(a.json['pedidoId'], b.json['pedidoId']);
    assert.deepEqual(JSON.parse((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'diego' })).texto), [a.json['pedidoId']]);
  } finally { await s.cerrar(); }
});

// Servidor mínimo sobre el mismo circuito para mirar el registro de accesos.
async function conRegistro<T>(f: (puerto: number, registro: RegistroAccesos, laura: Usuario) => Promise<T>): Promise<T> {
  const circuito = crearCircuito({ reloj: relojFijo(), bandejaDemo: '', avisar: () => {} });
  const laura = USUARIOS.find((u) => u.id === 'laura') as Usuario;
  await circuito.recibir(laura, { canal: 'chat', cuerpo: T_INC });
  const server = createServer(crearManejador(circuito.permisos));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await f((server.address() as AddressInfo).port, circuito.permisos.registro as RegistroAccesos, laura);
  } finally {
    await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
  }
}

test('CA-F21: Beto con el ID de Laura y con P-9999 recibe respuestas idénticas salvo Date, y cada una deja acceso_denegado', async () => {
  await conRegistro(async (puerto, registro) => {
    const ajeno = await pedir(puerto, { ruta: '/pedidos/P-0001/estado', xUser: 'beto' });
    const inexistente = await pedir(puerto, { ruta: '/pedidos/P-9999/estado', xUser: 'beto' });
    assert.equal(ajeno.status, 404);
    assert.equal(ajeno.status, inexistente.status);
    assert.equal(ajeno.texto, inexistente.texto);
    const sinFecha = (c: Record<string, unknown>): Record<string, unknown> => { const { date: _, ...resto } = c; return resto; };
    assert.deepEqual(sinFecha(ajeno.cabeceras), sinFecha(inexistente.cabeceras));
    const l = await registro.leerDesde(null);
    assert.equal(l.clase, 'ok');
    const hechos = l.clase === 'ok' ? l.hechos : [];
    assert.deepEqual(hechos.map((h) => [h.pedidoId, h.usuario, h.accion]), [['P-0001', 'beto', 'acceso_denegado'], ['P-9999', 'beto', 'acceso_denegado']]);
  });
});

test('CA-F19: Laura ve su pedido por /estado y queda acceso_permitido; el admin recibe 404 aunque sea suyo el email', async () => {
  await conRegistro(async (puerto, registro) => {
    const r = await pedir(puerto, { ruta: '/pedidos/P-0001/estado', xUser: 'laura' });
    assert.equal(r.status, 200);
    assert.equal((await pedir(puerto, { ruta: '/pedidos/P-0001/estado', xUser: 'irene' })).status, 404);
    const l = await registro.leerDesde(null);
    assert.deepEqual((l.clase === 'ok' ? l.hechos : []).map((h) => h.accion), ['acceso_permitido', 'acceso_denegado']);
  });
});
