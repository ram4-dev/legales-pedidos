import test from 'node:test';
import assert from 'node:assert/strict';
import { USUARIOS } from '../../app/src/contrato/index.ts';
import { T_INC, T_RESP, accion, flujoBasico, levantar, mandar, pedir, subir } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
const entrega = (puerto: number, usuario: string | undefined, id: string) =>
  pedir(puerto, usuario === undefined ? { ruta: `/api/entregas/${id}` } : { ruta: `/api/entregas/${id}`, xUser: usuario });

test('entrega: el solicitante descarga la versión vigente de su pedido completado, como adjunto', async () => {
  const s = await levantar();
  try {
    const id = await flujoBasico(s.puerto);
    const r = await entrega(s.puerto, 'laura', id);
    assert.equal(r.status, 200);
    assert.equal(r.texto, 'borrador ficticio');
    assert.equal(r.cabeceras['content-type'], 'application/octet-stream');
    assert.equal(r.cabeceras['content-disposition'], `attachment; filename="${id}-v1"`);
    assert.equal(r.cabeceras['x-content-type-options'], 'nosniff');
  } finally { await s.cerrar(); }
});

test('entrega: nadie más la recibe, ni el solicitante antes de completar; todos ven el 404 único', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    const id = a.json['pedidoId'] ?? '';
    await subir(s.puerto, 'carla', 'e-1', id, 'documento final');
    assert.equal((await accion(s.puerto, 'carla', 'e-2', 'marcar_listo', id)).status, 200);
    // Listo para entrega no es entregado.
    assert.equal((await entrega(s.puerto, 'laura', id)).texto, NO_ENCONTRADO);
    assert.equal((await accion(s.puerto, 'carla', 'e-3', 'completar', id)).status, 200);
    assert.equal((await entrega(s.puerto, 'laura', id)).status, 200);
    for (const u of [...USUARIOS.map((x) => x.id).filter((x) => x !== 'laura'), undefined]) {
      const r = await entrega(s.puerto, u, id);
      assert.equal(r.status, 404, String(u));
      assert.equal(r.texto, NO_ENCONTRADO);
    }
    assert.equal((await entrega(s.puerto, 'laura', 'P-9999')).texto, NO_ENCONTRADO);
  } finally { await s.cerrar(); }
});
