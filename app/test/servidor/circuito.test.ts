import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, TRAMPAS, levantar, levantarConPermisos, mandar, pedir } from './ayudas.ts';

async function estado(puerto: number, id: string, usuario: string): Promise<unknown> {
  const r = await pedir(puerto, { ruta: `/pedidos/${id}/estado`, xUser: usuario });
  assert.equal(r.status, 200);
  return JSON.parse(r.texto);
}

test('CA-F11: T-INC deja el pedido incompleto con falta contraparte y proposito', async () => {
  const s = await levantarConPermisos();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    assert.deepEqual(await estado(s.permisos, a.json['pedidoId'] ?? '', 'laura'), {
      id: 'P-0001', estado: 'incompleto', responsable: null, falta: ['contraparte', 'proposito'],
    });
  } finally { await s.cerrar(); }
});

test('CA-F12: T-RESP en el hilo lo deja en_plantilla, asignado por el despacho a Carla y sin faltantes (el Triage lo recibió)', async () => {
  const s = await levantarConPermisos();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    assert.deepEqual(await estado(s.permisos, 'P-0001', 'laura'), { id: 'P-0001', estado: 'en_plantilla', responsable: 'carla', falta: [] });
  } finally { await s.cerrar(); }
});

test('CA-F12: un pedido completo entra a su cola al llegar, también por correo', async () => {
  const s = await levantarConPermisos();
  try {
    await mandar(s.puerto, 'diego', { canal: 'correo', asunto: 'NDA Beta SRL', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
    assert.equal(((await estado(s.permisos, 'P-0001', 'diego')) as { estado: string }).estado, 'en_plantilla');
  } finally { await s.cerrar(); }
});

test('CA-F8: peticiones simultáneas se atienden en serie y cada pedido recibe su ID', async () => {
  const s = await levantar();
  try {
    const rs = await Promise.all(['Zeta', 'Alfa', 'Beta', 'Gama'].map((n, i) =>
      mandar(s.puerto, i % 2 === 0 ? 'laura' : 'ana', { canal: 'chat', cuerpo: `Necesito un NDA con ${n} SA para evaluar ${n}` })));
    const ids = rs.map((r) => r.json['pedidoId']).sort();
    assert.deepEqual(ids, ['P-0001', 'P-0002', 'P-0003', 'P-0004']);
    assert.deepEqual(rs.map((r) => r.json['mensaje']).sort(), ['m-1', 'm-2', 'm-3', 'm-4']);
  } finally { await s.cerrar(); }
});

test('CA-F31: las trampas del asunto y el cuerpo no salen por ninguna respuesta de /estado ni /mis-pedidos', async () => {
  const s = await levantarConPermisos();
  try {
    await mandar(s.puerto, 'laura', { canal: 'correo', asunto: TRAMPAS.asunto, cuerpo: `Necesito un NDA ${TRAMPAS.cuerpo}` });
    const textos = [
      (await pedir(s.permisos, { ruta: '/pedidos/P-0001/estado', xUser: 'laura' })).texto,
      (await pedir(s.permisos, { ruta: '/pedidos/P-0001', xUser: 'laura' })).texto,
      (await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto,
      (await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'laura' })).texto,
    ];
    for (const t of textos) assert.doesNotMatch(t, /trampa/);
  } finally { await s.cerrar(); }
});
