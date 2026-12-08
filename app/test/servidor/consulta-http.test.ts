import test from 'node:test';
import assert from 'node:assert/strict';
import { iniciar, AVISO_INESPERADO } from '../../src/servidor/http.ts';
import type { DecisorPermisos, FuenteHechos, HechoPermisos } from '../../src/contrato/index.ts';
import { DECISOR_CAIDO, DECISOR_MEMORIA, T_INC, T_RESP, levantar, mandar, pedir, relojFijo } from './ayudas.ts';
import type { Respuesta } from './ayudas.ts';
import { DIRECTORIO } from '../permisos-falso.ts';

// GET /pedidos/{id}/estado y GET /pedidos/{id} los atiende app: el 404 es uno solo, sea que el pedido no exista,
// que el usuario no lo pueda ver o que permisos no conteste.
const NO_ENCONTRADO = '{"error":"no encontrado"}';
const sinDate = (r: Respuesta): Record<string, unknown> => { const { date: _, ...resto } = r.cabeceras; return resto; };
function igualA404(r: Respuesta, ref: Respuesta, msg: string): void {
  assert.equal(r.status, 404, msg);
  assert.equal(r.texto, NO_ENCONTRADO, msg);
  assert.deepEqual(sinDate(r), sinDate(ref), msg);
}
async function conPedido(puerto: number): Promise<string> {
  const a = await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
  await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
  return a.json['pedidoId'] ?? '';
}

test('la solicitante ve el estado de su pedido; otro empleado, sin X-User, desconocido, dos X-User o un pedido que no existe reciben el mismo 404', async () => {
  const s = await levantar();
  try {
    const id = await conPedido(s.puerto);
    const laura = await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' });
    assert.equal(laura.status, 200);
    assert.deepEqual(JSON.parse(laura.texto), { id, estado: 'en_plantilla', responsable: 'carla', falta: [] });
    assert.equal(laura.cabeceras['content-type'], 'application/json; charset=utf-8');
    assert.equal(laura.cabeceras['cache-control'], 'no-store');
    const ref = await pedir(s.puerto, { ruta: '/pedidos/P-9999/estado', xUser: 'beto' });
    for (const [nombre, p] of [
      ['beto', { xUser: 'beto' }], ['sin X-User', {}], ['zoe', { xUser: 'zoe' }], ['Laura', { xUser: 'Laura' }], ['dos X-User', { xUser: ['laura', 'beto'] }],
    ] as const) {
      igualA404(await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, ...p }), ref, `estado ${nombre}`);
      igualA404(await pedir(s.puerto, { ruta: `/pedidos/${id}`, ...p }), ref, `pedido ${nombre}`);
    }
  } finally { await s.cerrar(); }
});

test('IDs mal formados, otras rutas bajo /pedidos y otros métodos dan el 404 sin preguntarle a permisos', async () => {
  const preguntas: string[] = [];
  const decisor: DecisorPermisos = { ...DECISOR_MEMORIA, campos: async (u, id, f) => { preguntas.push(id); return DECISOR_MEMORIA.campos(u, id, f); } };
  const s = await levantar({ decisor });
  try {
    const id = await conPedido(s.puerto);
    const ref = await pedir(s.puerto, { ruta: '/pedidos/P-9999/estado', xUser: 'laura' });
    preguntas.length = 0;
    const casos: [string, Parameters<typeof pedir>[1]][] = [
      ['id corto', { ruta: '/pedidos/P-1/estado', xUser: 'laura' }], ['minúsculas', { ruta: `/pedidos/${id.toLowerCase()}`, xUser: 'laura' }],
      ['barra final', { ruta: `/pedidos/${id}/`, xUser: 'laura' }], ['otra subruta', { ruta: `/pedidos/${id}/contenido`, xUser: 'laura' }],
      ['sin id', { ruta: '/pedidos/', xUser: 'laura' }], ['POST', { metodo: 'POST', ruta: `/pedidos/${id}/estado`, xUser: 'laura', cuerpo: {} }],
      ['DELETE', { metodo: 'DELETE', ruta: `/pedidos/${id}`, xUser: 'laura' }], ['codificado', { ruta: `/pedidos/${encodeURIComponent(id)}%2Festado`, xUser: 'laura' }],
    ];
    for (const [nombre, p] of casos) igualA404(await pedir(s.puerto, p), ref, nombre);
    assert.deepEqual(preguntas, []);
    const head = await pedir(s.puerto, { metodo: 'HEAD', ruta: `/pedidos/${id}/estado`, xUser: 'laura' });
    assert.deepEqual([head.status, head.texto], [404, '']);
  } finally { await s.cerrar(); }
});

test('X-Rol, ?rol= y ?campos= no cambian la respuesta, y la respuesta no trae rol, campos ni solicitantes', async () => {
  const s = await levantar();
  try {
    const id = await conPedido(s.puerto);
    const base = await pedir(s.puerto, { ruta: `/pedidos/${id}`, xUser: 'laura' });
    const pistas = await pedir(s.puerto, { ruta: `/pedidos/${id}?rol=legales_responsable&campos=contenido`, xUser: 'laura', cabeceras: { 'x-rol': 'legales_responsable' } });
    assert.equal(pistas.texto, base.texto);
    for (const clave of ['rol', 'campos', 'contenido', 'adjuntos', 'solicitantes']) assert.ok(!(clave in (JSON.parse(base.texto) as object)), clave);
    igualA404(await pedir(s.puerto, { ruta: `/pedidos/${id}`, xUser: 'beto', cabeceras: { 'x-rol': 'legales_responsable' } }), await pedir(s.puerto, { ruta: '/pedidos/P-9999', xUser: 'beto' }), 'beto con X-Rol');
  } finally { await s.cerrar(); }
});

test('con permisos caído el 404 único; si el decisor rechaza, el mismo 404 (nunca un 500) con una línea fija, y la consulta siguiente responde', async () => {
  const caido = await levantar({ decisor: DECISOR_CAIDO });
  try {
    const id = await conPedido(caido.puerto);
    igualA404(await pedir(caido.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' }), await pedir(caido.puerto, { ruta: '/pedidos/P-9999/estado', xUser: 'laura' }), 'caído');
  } finally { await caido.cerrar(); }

  const avisos: string[] = [];
  let romper = true;
  const decisor: DecisorPermisos = { ...DECISOR_MEMORIA, campos: async (u, id, f) => { if (romper) throw new Error('trampa-9c1d'); return DECISOR_MEMORIA.campos(u, id, f); } };
  const sinPermisos: FuenteHechos<HechoPermisos> = { leerDesde: () => Promise.reject(new Error('sin permisos')) };
  const s = await iniciar({ personas: DIRECTORIO, puerto: 0, reloj: relojFijo(), avisar: (l) => { avisos.push(l); }, permisos: sinPermisos, decisor });
  try {
    const id = await conPedido(s.puerto);
    const r = await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' });
    assert.deepEqual([r.status, r.texto], [404, NO_ENCONTRADO]);
    assert.deepEqual(avisos, [AVISO_INESPERADO]);
    romper = false;
    assert.equal((await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' })).status, 200);
  } finally { await s.cerrar(); }
});
