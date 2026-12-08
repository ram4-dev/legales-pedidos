import test from 'node:test';
import assert from 'node:assert/strict';
import { CABECERA_FIRMA, RUTA_ACCESO, RUTA_CAMPOS, RUTA_HECHOS, RUTA_VISIBLES, firmarConCuerpo, firmarPedido } from '../../src/contrato/index.ts';
import { T_INC, T_RESP, levantar, mandar, pedir } from './ayudas.ts';
import type { Pedido } from './ayudas.ts';

const SECRETO = 'secreto-interno-5e1c';
const NO_ENCONTRADO = '{"error":"no encontrado"}';

// app no atiende nada interno: le pregunta a la API de permisos, que nunca le pide datos a app.
test('app no atiende /interno/*: las viejas rutas de ficha y detalle y las de permisos dan el 404 único, firmadas o no', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    const id = a.json['pedidoId'] ?? '';
    const cuerpo = { usuario: 'carla', pedidoId: id, ficha: null };
    const bytes = new TextEncoder().encode(JSON.stringify(cuerpo));
    const casos: [string, Pedido][] = [];
    for (const ruta of [`/interno/pedidos/${id}/ficha`, `/interno/pedidos/${id}/detalle`, RUTA_HECHOS]) {
      casos.push([`${ruta} sin firma`, { ruta, xUser: 'carla' }]);
      casos.push([`${ruta} firmada`, { ruta, cabeceras: { [CABECERA_FIRMA]: await firmarPedido(SECRETO, 'GET', ruta) } }]);
    }
    for (const ruta of [RUTA_VISIBLES, RUTA_ACCESO, RUTA_CAMPOS]) {
      casos.push([`${ruta} sin firma`, { metodo: 'POST', ruta, cuerpo }]);
      casos.push([`${ruta} firmada`, { metodo: 'POST', ruta, cuerpo, cabeceras: { [CABECERA_FIRMA]: await firmarConCuerpo(SECRETO, 'POST', ruta, bytes) } }]);
    }
    for (const [nombre, p] of casos) {
      const r = await pedir(s.puerto, p);
      assert.equal(r.status, 404, nombre);
      assert.equal(r.texto, NO_ENCONTRADO, nombre);
    }
  } finally { await s.cerrar(); }
});
