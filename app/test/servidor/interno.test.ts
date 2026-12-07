import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CABECERA_FIRMA, RUTA_ACCESO, RUTA_VISIBLES, firmarConCuerpo, firmarPedido, llamarInterno, respuestaDetalle, respuestaFicha, rutaDetalle, rutaFicha,
} from '../../src/contrato/index.ts';
import { T_INC, T_RESP, levantar, mandar, pedir, subir } from './ayudas.ts';
import type { Pedido } from './ayudas.ts';

const SECRETO = 'secreto-interno-5e1c';
const NO_ENCONTRADO = '{"error":"no encontrado"}';
const firmado = async (ruta: string, secreto = SECRETO, metodo = 'GET', t?: number): Promise<Record<string, string>> =>
  ({ [CABECERA_FIRMA]: t === undefined ? await firmarPedido(secreto, metodo, ruta) : await firmarPedido(secreto, metodo, ruta, t) });

// Laura manda T-INC y T-RESP; el despacho se lo asigna a Carla, que sube un borrador.
async function conPedido(puerto: number): Promise<string> {
  const a = await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
  await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
  const id = a.json['pedidoId'] ?? '';
  assert.equal((await subir(puerto, 'carla', 'v-1', id, 'borrador ficticio')).status, 200);
  return id;
}

test('#33: con la firma del contrato, ficha y detalle responden lo que espera el cliente de la API de permisos', async () => {
  const s = await levantar(SECRETO);
  try {
    const id = await conPedido(s.puerto);
    const destino = { url: `http://127.0.0.1:${s.puerto}`, secreto: SECRETO };
    const f = await llamarInterno(destino, rutaFicha(id));
    assert.equal(f.clase, 'ok');
    assert.deepEqual(respuestaFicha(f.clase === 'ok' ? f.cuerpo : undefined, id), {
      clase: 'ok', ficha: { id, estado: 'en_plantilla', responsable: 'carla', falta: [], solicitantes: ['laura.gomez@empresa.test'] },
    });
    const d = await llamarInterno(destino, rutaDetalle(id));
    const detalle = respuestaDetalle(d.clase === 'ok' ? d.cuerpo : undefined, id);
    assert.equal(detalle?.clase, 'ok');
    if (detalle?.clase !== 'ok') return;
    assert.deepEqual(detalle.detalle.contenido.campos, { contraparte: 'Acme SA', proposito: 'evaluar integracion' });
    assert.deepEqual(detalle.detalle.contenido.versiones.map((v) => [v.version, v.bytes, v.subidoPor]), [[1, 17, 'carla']]);
    for (const ruta of [rutaFicha('P-9999'), rutaDetalle('P-9999')]) {
      const r = await llamarInterno(destino, ruta);
      assert.deepEqual(r, { clase: 'ok', cuerpo: { clase: 'no_existe' } }, ruta);
    }
  } finally { await s.cerrar(); }
});

test('#33: sin firma válida, con otro método, otra ruta interna o un ID que no decodifica, /interno/* da el 404 único', async () => {
  const s = await levantar(SECRETO);
  try {
    const id = await conPedido(s.puerto);
    const ruta = rutaFicha(id);
    const casos: [string, Pedido][] = [
      ['sin firma', { ruta }],
      ['otro secreto', { ruta, cabeceras: await firmado(ruta, 'otro-secreto') }],
      ['firma de otra ruta', { ruta, cabeceras: await firmado(rutaDetalle(id)) }],
      ['firma sin la query que viaja', { ruta: `${ruta}?x=1`, cabeceras: await firmado(ruta) }],
      ['firma vieja', { ruta, cabeceras: await firmado(ruta, SECRETO, 'GET', Math.floor(Date.now() / 1000) - 600) }],
      ['POST firmado', { metodo: 'POST', ruta, cabeceras: await firmado(ruta, SECRETO, 'POST') }],
      ['ruta interna desconocida', { ruta: '/interno/pedidos/P-0001/otra', cabeceras: await firmado('/interno/pedidos/P-0001/otra') }],
      ['hechos de permisos', { ruta: '/interno/permisos/hechos', cabeceras: await firmado('/interno/permisos/hechos') }],
      ['ID que no decodifica', { ruta: '/interno/pedidos/%E0%A4%A/ficha', cabeceras: await firmado('/interno/pedidos/%E0%A4%A/ficha') }],
      ['X-User no reemplaza la firma', { ruta, xUser: 'carla' }],
    ];
    for (const [nombre, p] of casos) {
      const r = await pedir(s.puerto, p);
      assert.equal(r.status, 404, nombre);
      assert.equal(r.texto, NO_ENCONTRADO, nombre);
    }
    // La misma ruta, bien firmada, sí responde.
    assert.equal((await pedir(s.puerto, { ruta, cabeceras: await firmado(ruta) })).status, 200);
  } finally { await s.cerrar(); }
});

test('#33: /interno/* no se alcanza con X-User por /api/* ni al revés', async () => {
  const s = await levantar(SECRETO);
  try {
    await conPedido(s.puerto);
    assert.equal((await pedir(s.puerto, { ruta: '/api/interno/pedidos/P-0001/ficha', xUser: 'carla' })).status, 404);
    assert.equal((await pedir(s.puerto, { ruta: '/interno/pedidos/P-0001/ficha', xUser: 'carla' })).status, 404);
  } finally { await s.cerrar(); }
});

test('CA-U31: app no atiende POST /interno/permisos/visibles ni /interno/permisos/acceso: el 404 único', async () => {
  const s = await levantar(SECRETO);
  try {
    const cuerpo = { usuario: 'carla', fichas: [] };
    const bytes = new TextEncoder().encode(JSON.stringify(cuerpo));
    for (const ruta of [RUTA_VISIBLES, RUTA_ACCESO]) {
      const variantes: readonly (readonly [string, Pedido])[] = [
        ['sin cuerpo ni firma', { metodo: 'POST', ruta }],
        ['con cuerpo sin firma', { metodo: 'POST', ruta, cuerpo }],
        ['con firma v1', { metodo: 'POST', ruta, cuerpo, cabeceras: await firmado(ruta, SECRETO, 'POST') }],
        ['con firma v2 válida', { metodo: 'POST', ruta, cuerpo, cabeceras: { [CABECERA_FIRMA]: await firmarConCuerpo(SECRETO, 'POST', ruta, bytes) } }],
        ['GET con firma v1', { ruta, cabeceras: await firmado(ruta) }],
      ];
      for (const [nombre, p] of variantes) {
        const r = await pedir(s.puerto, p);
        assert.equal(r.status, 404, `${ruta} ${nombre}`);
        assert.equal(r.texto, NO_ENCONTRADO, `${ruta} ${nombre}`);
      }
    }
  } finally { await s.cerrar(); }
});
