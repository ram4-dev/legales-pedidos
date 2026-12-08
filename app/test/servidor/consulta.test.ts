import test from 'node:test';
import assert from 'node:assert/strict';
import { FICHAS } from '../../src/contrato/index.ts';
import { camposVisibles, usuarioPorId } from '../permisos-falso.ts';
import type { DetallePedido, FichaEstado, LecturaContenido, LecturaEstado } from '../../src/contrato/index.ts';
import { consultarEstado, consultarPedido } from '../../src/servidor/consulta.ts';
import type { DepsConsulta, PedidoVisible } from '../../src/servidor/consulta.ts';

// La consulta de un pedido en app: lee la ficha, le pregunta a permisos y arma la respuesta con lo que permisos dejó ver.
// Acá permisos son las reglas del contrato en memoria; cada pregunta queda anotada.

const DETALLE_P0004: DetallePedido = {
  contenido: {
    campos: { contraparte: 'Acme SA', objeto_servicio: 'evaluar integracion' },
    versiones: [{
      pedidoId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 17, subidoPor: 'carla', en: '2026-12-01T09:08:00.000Z', link: 'interno:documentos/P-0004/v1',
    }],
  },
  adjuntos: [{ nombre: 'borrador.docx', tipoMime: 'application/msword', bytes: 2048 }],
};
const TRAMPAS = { texto: 'texto-trampa-9c1d', cuerpo: 'cuerpo-extra-9c1d', datos: 'datos-trampa-9c1d', contenido: 'contenido-trampa-7f3a' } as const;

interface Pregunta { readonly usuario: string | null; readonly pedidoId: string; readonly ficha: FichaEstado | undefined }
function deps(o: { lectura?: LecturaEstado; contenido?: LecturaContenido; campos?: DepsConsulta['decisor']['campos'] } = {}): {
  d: DepsConsulta; preguntas: Pregunta[]; detalles: string[];
} {
  const preguntas: Pregunta[] = [];
  const detalles: string[] = [];
  const mapa = new Map(Object.values(FICHAS).map((f) => [f.id, f]));
  const d: DepsConsulta = {
    lectura: o.lectura ?? { ficha: async (id) => mapa.get(id) },
    contenido: o.contenido ?? { detalle: async (id) => { detalles.push(id); return id === 'P-0004' ? DETALLE_P0004 : undefined; } },
    decisor: {
      campos: async (usuario, pedidoId, ficha) => {
        preguntas.push({ usuario, pedidoId, ficha });
        return o.campos !== undefined ? o.campos(usuario, pedidoId, ficha) : camposVisibles(usuario === null ? undefined : usuarioPorId(usuario), ficha);
      },
    },
  };
  return { d, preguntas, detalles };
}

const CUATRO = ['estado', 'falta', 'id', 'responsable'];
const SEIS = ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable'];
const claves = (r: object | undefined): string[] | 'no_encontrado' => (r === undefined ? 'no_encontrado' : Object.keys(r).sort());

test('estado: ana sobre P-0003 ve id, estado, responsable y falta de la ficha', async () => {
  assert.deepEqual(await consultarEstado('P-0003', 'ana', deps().d), { id: 'P-0003', estado: 'en_triage', responsable: null, falta: [] });
});

test('estado: los roles reciben exactamente sus claves; sin usuario, desconocido, otro empleado o pedido ajeno da el 404', async () => {
  const tabla = [
    ['ana', 'P-0003', CUATRO], ['carla', 'P-0004', CUATRO], ['julia', 'P-0004', CUATRO], ['sofia', 'P-0004', CUATRO],
    ['beto', 'P-0003', 'no_encontrado'], ['ana', 'P-0004', 'no_encontrado'], [null, 'P-0003', 'no_encontrado'], ['zoe', 'P-0003', 'no_encontrado'],
    ['carla', 'P-9999', 'no_encontrado'],
  ] as const;
  for (const [u, id, esperado] of tabla) assert.deepEqual(claves(await consultarEstado(id, u, deps().d)), esperado, `${String(u)} ${id}`);
});

test('a permisos se le pregunta siempre, una vez, también sin usuario o por un pedido que no existe (ficha undefined)', async () => {
  const { d, preguntas } = deps();
  await consultarEstado('P-0003', null, d);
  await consultarEstado('P-0003', 'beto', d);
  await consultarEstado('P-9999', 'beto', d);
  await consultarPedido('P-0004', 'carla', d);
  assert.deepEqual(preguntas.map((p) => [p.usuario, p.pedidoId, p.ficha?.id]), [[null, 'P-0003', 'P-0003'], ['beto', 'P-0003', 'P-0003'], ['beto', 'P-9999', undefined], ['carla', 'P-0004', 'P-0004']]);
});

test('si permisos no deja ver nada (o no contestó: el decisor da []), es el 404 aunque las reglas lo permitieran', async () => {
  const { d } = deps({ campos: async () => [] });
  assert.equal(await consultarEstado('P-0003', 'ana', d), undefined);
  assert.equal(await consultarPedido('P-0004', 'carla', d), undefined);
});

test('la respuesta tiene solo los campos que permisos devolvió', async () => {
  const { d } = deps({ campos: async () => ['estado'] });
  assert.deepEqual(await consultarEstado('P-0004', 'carla', d), { id: 'P-0004', estado: 'en_plantilla' });
});

test('/estado nunca trae contenido ni adjuntos, ni para el responsable, y no lee el detalle', async () => {
  const { d, detalles } = deps();
  assert.deepEqual(claves(await consultarEstado('P-0004', 'carla', d)), CUATRO);
  assert.deepEqual(detalles, []);
});

test('pedido: claves exactas por rol, y el 404 para el resto', async () => {
  const tabla: readonly [string, string | null, string, string[] | 'no_encontrado'][] = [
    ['responsable', 'carla', 'P-0004', SEIS], ['solicitante', 'laura', 'P-0004', CUATRO], ['otra de Legales', 'pablo', 'P-0004', CUATRO],
    ['otro empleado', 'beto', 'P-0004', 'no_encontrado'], ['solicitante de otro pedido', 'martin', 'P-0004', 'no_encontrado'],
    ['admin', 'irene', 'P-0004', 'no_encontrado'], ['desconocido', 'nadie', 'P-0004', 'no_encontrado'], ['sin X-User', null, 'P-0004', 'no_encontrado'],
    ['inexistente', 'carla', 'P-9999', 'no_encontrado'],
  ];
  for (const [nombre, u, id, esperado] of tabla) assert.deepEqual(claves(await consultarPedido(id, u, deps().d)), esperado, nombre);
});

test('pedido: el responsable recibe campos, versiones y adjuntos en el orden id, estado, responsable, falta, contenido, adjuntos', async () => {
  const r = await consultarPedido('P-0004', 'carla', deps().d);
  assert.ok(r !== undefined);
  assert.deepEqual(Object.keys(r), ['id', 'estado', 'responsable', 'falta', 'contenido', 'adjuntos']);
  assert.deepEqual(r.contenido, DETALLE_P0004.contenido);
  assert.deepEqual(r.adjuntos, DETALLE_P0004.adjuntos);
});

test('pedido: el detalle se lee solo para quien ve contenido; sin detalle para el ID, contenido y adjuntos vacíos', async () => {
  const { d, detalles } = deps();
  for (const u of ['laura', 'sofia', 'pablo', 'julia', 'beto', 'irene', 'martin', 'nadie', null]) await consultarPedido('P-0004', u, d);
  await consultarPedido('P-9999', 'carla', d);
  assert.deepEqual(detalles, []);
  await consultarPedido('P-0004', 'carla', d);
  assert.deepEqual(detalles, ['P-0004']);
  const sin = deps({ contenido: { detalle: async () => undefined } });
  const r = await consultarPedido('P-0004', 'carla', sin.d);
  assert.deepEqual({ contenido: r?.contenido, adjuntos: r?.adjuntos }, { contenido: { campos: {}, versiones: [] }, adjuntos: [] });
});

test('privacidad: una ficha o un detalle con claves extra no deja salir nada fuera de las claves de la respuesta', async () => {
  const fichaTrampa = { ...FICHAS.en_plantilla, contenido: TRAMPAS.contenido, cuerpo: TRAMPAS.cuerpo } as unknown as FichaEstado;
  const v = { ...DETALLE_P0004.contenido.versiones[0], contenido: TRAMPAS.contenido, texto: TRAMPAS.texto };
  const detalleTrampa = {
    contenido: { campos: { ...DETALLE_P0004.contenido.campos, texto: TRAMPAS.texto, datos: TRAMPAS.datos, plazo: 7 }, versiones: [v], cuerpo: TRAMPAS.cuerpo },
    adjuntos: [{ ...DETALLE_P0004.adjuntos[0], datos: TRAMPAS.datos }],
    texto: TRAMPAS.texto,
  } as unknown as DetallePedido;
  const { d } = deps({ lectura: { ficha: async (id) => (id === 'P-0004' ? fichaTrampa : undefined) }, contenido: { detalle: async () => detalleTrampa } });
  const respuestas: (PedidoVisible | undefined)[] = [];
  for (const u of ['carla', 'laura', 'julia']) {
    respuestas.push(await consultarEstado('P-0004', u, d));
    respuestas.push(await consultarPedido('P-0004', u, d));
  }
  const r = respuestas[1];
  assert.ok(r?.contenido !== undefined);
  assert.deepEqual(r.contenido, DETALLE_P0004.contenido);
  assert.deepEqual(Object.keys(r.contenido.versiones[0] ?? {}), ['pedidoId', 'version', 'sha256', 'bytes', 'subidoPor', 'en', 'link']);
  assert.deepEqual(r.adjuntos, DETALLE_P0004.adjuntos);
  const texto = JSON.stringify(respuestas);
  for (const t of [...Object.values(TRAMPAS), '@', '"solicitantes"', '"cuerpo"']) assert.ok(!texto.includes(t), t);
});
