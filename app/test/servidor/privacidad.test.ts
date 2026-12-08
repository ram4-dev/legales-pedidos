import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAVES_CONTENIDO } from '../../src/contrato/index.ts';
import { USUARIOS } from '../permisos-falso.ts';
import { TRAMPAS, accion, json, levantar, levantarConPermisos, mandar, pedir, subir } from './ayudas.ts';
import type { ConPermisos, Respuesta } from './ayudas.ts';

const CUERPO_BASE = 'Necesito un NDA con Acme SA para evaluar integracion';
const ESTADO = ['estado', 'falta', 'id', 'responsable'];

interface Recorrido { readonly usuario: string; readonly ruta: string; readonly metodo: string; readonly r: Respuesta }

function claves(v: unknown, acumulado: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) for (const x of v) claves(x, acumulado);
  else if (typeof v === 'object' && v !== null) {
    for (const [k, x] of Object.entries(v)) { acumulado.add(k); claves(x, acumulado); }
  }
  return acumulado;
}
// Todos los strings del JSON con la clave que los contiene.
function strings(v: unknown, clave = '', salida: [string, string][] = []): [string, string][] {
  if (typeof v === 'string') salida.push([clave, v]);
  else if (Array.isArray(v)) for (const x of v) strings(x, clave, salida);
  else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) strings(x, k, salida);
  return salida;
}

// Flujo con trampas en asuntos y cuerpos (palabras que el Intake no extrae como campos) y recorrido de todas las rutas como las 11 identidades.
async function prepararYRecorrer(s: ConPermisos): Promise<{ id: string; recorridos: Recorrido[] }> {
  const puerto = s.puerto;
  const a = await mandar(puerto, 'laura', { canal: 'correo', asunto: `${TRAMPAS.asunto} P-0001`, cuerpo: `${TRAMPAS.cuerpo}. ${CUERPO_BASE}` });
  assert.equal(a.status, 200);
  const id = a.json['pedidoId'] ?? '';
  await mandar(puerto, 'ana', { canal: 'chat', cuerpo: `${TRAMPAS.cuerpo} Necesito un NDA` });
  await subir(puerto, 'carla', 'p-2', id, `bytes ${TRAMPAS.cuerpo}`);
  await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'beto' });
  await pedir(s.puerto, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' });

  const recorridos: Recorrido[] = [];
  const rutas: [string, string, unknown?][] = [
    ['GET', '/api/usuarios'], ['GET', '/api/simulador/enviados'], ['GET', '/api/simulador/demo'], ['GET', '/api/mis-pedidos'],
    ['GET', `/pedidos/${id}/estado`], ['GET', `/pedidos/${id}`], ['GET', '/pedidos/P-9999'], ['GET', '/pedidos/P-9999/estado'],
    ['GET', '/api/legales/tablero'], ['GET', '/api/notificaciones'], ['GET', '/api/auditoria'], ['GET', `/api/auditoria?pedidoId=${id}`], ['GET', '/api/metricas'],
    ['POST', '/api/simulador/mensajes', { canal: 'chat', cuerpo: `${TRAMPAS.cuerpo} Necesito un NDA` }],
    ['POST', '/api/legales/acciones', { requestId: 'rec', tipo: 'tomar', pedidoId: id }],
    ['POST', '/api/legales/versiones', { requestId: 'rec-v', pedidoId: id, contenidoBase64: Buffer.from(TRAMPAS.cuerpo).toString('base64') }],
  ];
  for (const u of USUARIOS) {
    for (const [metodo, ruta, cuerpo] of rutas) {
      const r = await pedir(s.puerto, cuerpo === undefined ? { metodo, ruta, xUser: u.id } : { metodo, ruta, xUser: u.id, cuerpo });
      recorridos.push({ usuario: u.id, ruta, metodo, r });
    }
  }
  return { id, recorridos };
}

test('CA-F31: ninguna respuesta lleva claves de contenido salvo el detalle de Carla, y ninguna lleva texto trampa', async () => {
  const s = await levantarConPermisos();
  try {
    const { id, recorridos } = await prepararYRecorrer(s);
    assert.equal(recorridos.length, 11 * 16);
    for (const { usuario, ruta, metodo, r } of recorridos) {
      const donde = `${metodo} ${ruta} como ${usuario}`;
      assert.doesNotMatch(r.texto, /trampa/, donde);
      if (r.status !== 200 && r.status !== 409) continue;
      const k = claves(JSON.parse(r.texto) as unknown);
      const esDetalleDeCarla = usuario === 'carla' && ruta === `/pedidos/${id}` && metodo === 'GET';
      for (const c of CLAVES_CONTENIDO) {
        if (esDetalleDeCarla && (c === 'campos' || c === 'adjuntos')) assert.ok(k.has(c), `${donde}: falta ${c}`);
        else assert.ok(!k.has(c), `${donde}: trae ${c}`);
      }
    }
  } finally { await s.cerrar(); }
});

test('CA-F31: claves exactas por ruta y por rol', async () => {
  const s = await levantarConPermisos();
  try {
    const { id, recorridos } = await prepararYRecorrer(s);
    const de = (usuario: string, ruta: string, metodo = 'GET'): Respuesta => {
      const r = recorridos.find((x) => x.usuario === usuario && x.ruta === ruta && x.metodo === metodo);
      assert.ok(r, `${metodo} ${ruta} ${usuario}`);
      return r.r;
    };
    const ks = (r: Respuesta): string[] => Object.keys(json(r)).sort();
    // Estado: solicitante y Legales ven 4 claves; el resto el 404 único.
    for (const u of ['laura', 'carla', 'pablo', 'julia', 'tomas']) {
      for (const ruta of [`/pedidos/${id}/estado`, `/pedidos/${id}`]) {
        if (u === 'carla' && ruta === `/pedidos/${id}`) continue;
        assert.equal(de(u, ruta).status, 200, `${u} ${ruta}`);
        assert.deepEqual(ks(de(u, ruta)), ESTADO, `${u} ${ruta}`);
      }
    }
    assert.deepEqual(ks(de('carla', `/pedidos/${id}/estado`)), ESTADO);
    assert.deepEqual(ks(de('carla', `/pedidos/${id}`)), ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable']);
    const detalle = json(de('carla', `/pedidos/${id}`)) as { contenido: { campos: Record<string, string>; versiones: Record<string, unknown>[] } };
    assert.deepEqual(Object.keys(detalle.contenido).sort(), ['campos', 'versiones']);
    assert.deepEqual(detalle.contenido.campos, { contraparte: 'Acme SA', proposito: 'evaluar integracion' });
    assert.deepEqual(Object.keys(detalle.contenido.versiones[0] ?? {}).sort(), ['bytes', 'en', 'link', 'pedidoId', 'sha256', 'subidoPor', 'version']);
    for (const u of ['beto', 'irene', 'sofia', 'martin', 'diego', 'ana']) {
      for (const ruta of [`/pedidos/${id}/estado`, `/pedidos/${id}`]) assert.equal(de(u, ruta).status, 404, `${u} ${ruta}`);
    }
    // Listas y filas.
    for (const u of USUARIOS) {
      const usuarios = JSON.parse(de(u.id, '/api/usuarios').texto) as Record<string, unknown>[];
      for (const x of usuarios) assert.deepEqual(Object.keys(x).sort(), x['rol'] === 'legales' ? ['id', 'nombre', 'rol', 'tarea'] : ['id', 'nombre', 'rol']);
      const tab = de(u.id, '/api/legales/tablero');
      if (u.rol === 'legales') {
        assert.deepEqual(ks(tab), ['incompletos', 'mios']);
        const t = json(tab) as { incompletos: Record<string, unknown>[]; mios: Record<string, unknown>[] };
        const filas = [...t.incompletos, ...t.mios];
        for (const f of filas) assert.deepEqual(Object.keys(f).sort(), ['estado', 'falta', 'id', 'responsable', 'tipo']);
      } else assert.equal(tab.status, 404, u.id);
      assert.equal(de(u.id, '/api/auditoria').status, u.rol === 'admin' ? 200 : 404, u.id);
      assert.equal(de(u.id, '/api/metricas').status, u.rol === 'admin' ? 200 : 404, u.id);
    }
    const mios = (json(de('carla', '/api/legales/tablero')) as { mios: Record<string, unknown>[] }).mios;
    assert.deepEqual(Object.keys(mios[0] ?? {}).sort(), ['estado', 'falta', 'id', 'responsable', 'tipo']);
    // Auditoría: solo claves de entrada, sin contenido.
    for (const e of JSON.parse(de('irene', '/api/auditoria').texto) as Record<string, unknown>[]) {
      for (const k of Object.keys(e)) assert.ok(['id', 'origen', 'en', 'pedidoId', 'quien', 'accion', 'de', 'a', 'cantidad'].includes(k), k);
    }
  } finally { await s.cerrar(); }
});

test('CA-F31: los emails solo aparecen como para de los avisos', async () => {
  const s = await levantarConPermisos();
  try {
    const { recorridos } = await prepararYRecorrer(s);
    let avisos = 0;
    for (const { usuario, ruta, metodo, r } of recorridos) {
      if (r.status !== 200) continue;
      const parseado = JSON.parse(r.texto) as unknown;
      for (const [k, v] of strings(parseado)) {
        if (!v.includes('@')) continue;
        assert.ok(ruta === '/api/notificaciones' && k === 'para', `${metodo} ${ruta} como ${usuario}: ${k}=${v}`);
        avisos++;
        assert.match(v, /@empresa\.test$/);
      }
    }
    assert.ok(avisos > 0, 'tendría que haber avisos con para');
  } finally { await s.cerrar(); }
});

test('CA-F31: ni siquiera el responsable recibe un texto que no sea un valor de campo extraído', async () => {
  const s = await levantarConPermisos();
  try {
    const { id } = await prepararYRecorrer(s);
    const r = await pedir(s.puerto, { ruta: `/pedidos/${id}`, xUser: 'carla' });
    assert.doesNotMatch(r.texto, /trampa|@/);
    const valores = strings(JSON.parse(r.texto)).map(([, v]) => v);
    assert.ok(valores.includes('Acme SA'));
  } finally { await s.cerrar(); }
});
