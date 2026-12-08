import test from 'node:test';
import assert from 'node:assert/strict';
import { AVISO_DECISOR, decisorHttp } from '../../src/contrato/index.ts';
import { USUARIOS } from '../permisos-falso.ts';
import { crearCircuito } from '../../src/servidor/circuito.ts';
import { iniciar } from '../../src/servidor/http.ts';
import {
  DECISOR_MEMORIA, T_INC, T_RESP, TRAMPAS, accion, asignados, decisorCambiable, flujoBasico, json, levantar, levantarConPermisos, mandar, nuevoSecreto, pedir, subir,
} from './ayudas.ts';
import type { ConPermisos, Respuesta } from './ayudas.ts';
import { levantarPermisosFalso } from './permisos-falso.ts';
import type { ModoPermisos } from './permisos-falso.ts';

const T_DIEGO = 'Necesito un contrato de arrendamiento';   // otro pedido incompleto, que no se funde con el NDA de laura
const NO_ENCONTRADO = '{"error":"no encontrado"}';
const b64 = (t: string): string => Buffer.from(t).toString('base64');
const IDENTIDADES: readonly (string | undefined)[] = [...USUARIOS.map((u) => u.id), undefined];
const LEGALES = ['carla', 'pablo', 'julia', 'tomas'] as const;
const CORREO_ADJUNTO = {
  canal: 'correo', asunto: 'Revisión', cuerpo: 'Necesito revisar este contrato.\nContraparte: Delta SA\nPropósito: renovar el servicio',
  adjuntos: [{ nombre: 'contrato-delta.txt', tipoMime: 'text/plain', base64: b64('contrato ficticio de Delta') }],
};

const de = (puerto: number, usuario: string | undefined, ruta: string): Promise<Respuesta> =>
  pedir(puerto, usuario === undefined ? { ruta } : { ruta, xUser: usuario });
interface Entrada { readonly origen: string; readonly accion: string; readonly pedidoId?: string; readonly quien: { readonly clase: string; readonly id?: string } }
const auditoria = async (puerto: number, pedidoId?: string): Promise<Entrada[]> => {
  const r = await de(puerto, 'irene', pedidoId === undefined ? '/api/auditoria' : `/api/auditoria?pedidoId=${pedidoId}`);
  assert.equal(r.status, 200);
  return JSON.parse(r.texto) as Entrada[];
};
const listados = async (puerto: number): Promise<number> => (await auditoria(puerto)).filter((e) => e.accion === 'listado').length;
const accesos = async (puerto: number, id: string): Promise<string[]> =>
  (await auditoria(puerto, id)).filter((e) => e.origen === 'permisos').map((e) => e.accion);
const responsableDe = async (puerto: number, id: string): Promise<string> =>
  Object.entries(await asignados(puerto)).find(([, ids]) => ids.includes(id))?.[0] ?? '';

// P-0001 de laura completado por carla; P-0002 de laura con adjunto, tomado por una persona de Legales; P-0003 de diego, incompleto.
async function escenario(s: { readonly puerto: number }): Promise<{ completado: string; conAdjunto: string; quien: string; incompleto: string }> {
  const completado = await flujoBasico(s.puerto);
  const r = await mandar(s.puerto, 'laura', CORREO_ADJUNTO);
  assert.equal(r.status, 200);
  const conAdjunto = r.json['pedidoId'] ?? '';
  const quien = await responsableDe(s.puerto, conAdjunto);
  assert.notEqual(quien, '');
  const incompleto = (await mandar(s.puerto, 'diego', { canal: 'chat', cuerpo: T_DIEGO })).json['pedidoId'] ?? '';
  return { completado, conAdjunto, quien, incompleto };
}

test('CA-U19 (real): el tablero de cada persona de Legales sale de la API de permisos con las mismas filas que hoy; laura, beto e irene reciben el 404 sin listado; una carga deja un listado', async () => {
  const s = await levantarConPermisos();
  try {
    const e = await escenario(s);
    for (const u of LEGALES) {
      const antes = await listados(s.puerto);
      const r = await de(s.puerto, u, '/api/legales/tablero');
      assert.equal(r.status, 200, u);
      const t = json(r) as { incompletos: Record<string, unknown>[]; mios: Record<string, unknown>[] };
      assert.deepEqual(t.incompletos.map((f) => f['id']), [e.incompleto], u);
      for (const f of [...t.incompletos, ...t.mios]) assert.deepEqual(Object.keys(f).sort(), ['estado', 'falta', 'id', 'responsable', 'tipo'], u);
      const mios = t.mios.map((f) => f['id']);
      assert.equal(mios.includes(e.conAdjunto), u === e.quien, u);
      assert.equal(mios.includes(e.completado), u === 'carla', u);
      assert.ok(t.mios.every((f) => f['responsable'] === u), u);
      assert.equal(await listados(s.puerto), antes + 1, `${u}: un solo listado`);
    }
    for (const u of ['laura', 'beto', 'irene']) {
      const antes = await listados(s.puerto);
      const r = await de(s.puerto, u, '/api/legales/tablero');
      assert.equal(r.status, 404, u);
      assert.equal(r.texto, NO_ENCONTRADO, u);
      assert.equal(await listados(s.puerto), antes, `${u}: sin listado`);
    }
  } finally { await s.cerrar(); }
  const vacio = await levantarConPermisos();
  try {
    const r = await de(vacio.puerto, 'carla', '/api/legales/tablero');
    assert.equal(r.texto, '{"incompletos":[],"mios":[]}');
    assert.equal(await listados(vacio.puerto), 1, 'también con el tablero vacío');
  } finally { await vacio.cerrar(); }
});

test('CA-U20 (real): mis pedidos de laura y diego trae solo los suyos ordenados; beto, irene, carla y pablo reciben []; una carga deja un listado', async () => {
  const s = await levantarConPermisos();
  try {
    const e = await escenario(s);
    const antes = await listados(s.puerto);
    assert.deepEqual(json(await de(s.puerto, 'laura', '/api/mis-pedidos')), [e.completado, e.conAdjunto].sort());
    assert.equal(await listados(s.puerto), antes + 1);
    assert.deepEqual(json(await de(s.puerto, 'diego', '/api/mis-pedidos')), [e.incompleto]);
    assert.equal(await listados(s.puerto), antes + 2);
    for (const u of ['beto', 'irene', 'carla', 'pablo']) {
      assert.equal((await de(s.puerto, u, '/api/mis-pedidos')).texto, '[]', u);
    }
    assert.equal(await listados(s.puerto), antes + 6);
  } finally { await s.cerrar(); }
});

test('CA-U21 (real): el adjunto lo descarga solo quien tomó el pedido; Legales no responsable, solicitante, otro empleado, admin y sin identidad reciben el 404; cada consulta deja su hecho y P-9999 ninguno', async () => {
  const s = await levantarConPermisos();
  try {
    const e = await escenario(s);
    const ruta = `/api/adjuntos/${e.conAdjunto}/0`;
    const antes = (await accesos(s.puerto, e.conAdjunto)).length;
    let esperados = 0;
    for (const u of IDENTIDADES) {
      const r = await de(s.puerto, u, ruta);
      if (u === e.quien) {
        assert.equal(r.status, 200);
        assert.equal(r.texto, 'contrato ficticio de Delta');
        assert.equal(r.cabeceras['content-type'], 'application/octet-stream');
        assert.match(String(r.cabeceras['content-disposition']), /^attachment; filename="contrato-delta.txt"/);
      } else assert.equal(r.texto, NO_ENCONTRADO, String(u));
      if (u !== undefined) esperados += 1;
    }
    const despues = await accesos(s.puerto, e.conAdjunto);
    assert.equal(despues.length - antes, esperados, 'un hecho por consulta con identidad');
    assert.equal(despues.filter((a) => a === 'acceso_permitido').length, 1);
    assert.equal(await de(s.puerto, e.quien, `/api/adjuntos/${e.conAdjunto}/1`).then((r) => r.texto), NO_ENCONTRADO);
    assert.equal((await accesos(s.puerto, e.conAdjunto)).length, despues.length + 1, 'el índice inexistente también deja su hecho');
    const todos = (await auditoria(s.puerto)).length;
    assert.equal((await de(s.puerto, e.quien, '/api/adjuntos/P-9999/0')).texto, NO_ENCONTRADO);
    assert.equal((await auditoria(s.puerto)).length, todos, 'P-9999 no deja hecho');
  } finally { await s.cerrar(); }
});

test('CA-U22 (real): la entrega la recibe solo laura con el pedido completado; antes de completar, carla, pablo, beto, irene y sin identidad reciben el 404; cada consulta deja su hecho', async () => {
  const s = await levantarConPermisos();
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    const id = a.json['pedidoId'] ?? '';
    const quien = await responsableDe(s.puerto, id);
    assert.equal((await subir(s.puerto, quien, 'u22-1', id, 'documento final')).status, 200);
    assert.equal((await accion(s.puerto, quien, 'u22-2', 'marcar_listo', id)).status, 200);
    const ruta = `/api/entregas/${id}`;
    assert.equal((await de(s.puerto, 'laura', ruta)).texto, NO_ENCONTRADO, 'listo para entrega no es entregado');
    assert.deepEqual(await accesos(s.puerto, id), ['acceso_denegado']);
    assert.equal((await accion(s.puerto, quien, 'u22-3', 'completar', id)).status, 200);
    const ok = await de(s.puerto, 'laura', ruta);
    assert.equal(ok.status, 200);
    assert.equal(ok.texto, 'documento final');
    assert.equal(ok.cabeceras['content-disposition'], `attachment; filename="${id}-v1"`);
    const antes = (await accesos(s.puerto, id)).length;
    let esperados = 0;
    for (const u of IDENTIDADES.filter((x) => x !== 'laura')) {
      assert.equal((await de(s.puerto, u, ruta)).texto, NO_ENCONTRADO, String(u));
      if (u !== undefined) esperados += 1;
    }
    const hechos = await accesos(s.puerto, id);
    assert.equal(hechos.length - antes, esperados);
    assert.equal(hechos.filter((a2) => a2 === 'acceso_permitido').length, 1, 'solo el de laura');
  } finally { await s.cerrar(); }
});

async function cargarDatos(s: { readonly puerto: number }): Promise<{ completado: string; conAdjunto: string; quien: string }> {
  const e = await escenario(s);
  return { completado: e.completado, conAdjunto: e.conAdjunto, quien: e.quien };
}
// Las cuatro pantallas con permisos que no decide: vacías o 404.
async function pantallasNegadas(puerto: number, d: { completado: string; conAdjunto: string; quien: string }, msg: string): Promise<void> {
  const t = await de(puerto, 'carla', '/api/legales/tablero');
  assert.equal(t.status, 200, msg);
  assert.equal(t.texto, '{"incompletos":[],"mios":[]}', msg);
  const m = await de(puerto, 'laura', '/api/mis-pedidos');
  assert.equal(m.status, 200, msg);
  assert.equal(m.texto, '[]', msg);
  assert.equal((await de(puerto, d.quien, `/api/adjuntos/${d.conAdjunto}/0`)).texto, NO_ENCONTRADO, msg);
  assert.equal((await de(puerto, 'laura', `/api/entregas/${d.completado}`)).texto, NO_ENCONTRADO, msg);
}

test('CA-U23 (real): con la API de permisos terminada, tablero y mis pedidos quedan vacíos, adjunto y entrega dan el 404, el resto responde y cada consulta avisa AVISO_DECISOR', async () => {
  const s: ConPermisos = await levantarConPermisos();
  try {
    const d = await cargarDatos(s);
    const antes = s.avisosDecisor.length;
    await s.cortarPermisos();
    await pantallasNegadas(s.puerto, d, 'permisos caído');
    assert.equal(s.avisosDecisor.length - antes, 4, 'un aviso por consulta negada');
    assert.ok(s.avisosDecisor.slice(antes).every((l) => l === AVISO_DECISOR));
    assert.equal((await pedir(s.puerto, { ruta: '/api/usuarios' })).status, 200);
    assert.equal((await mandar(s.puerto, 'beto', { canal: 'chat', cuerpo: T_INC })).status, 200);
    assert.equal(s.avisosDecisor.length - antes, 4, 'lo que no depende de permisos no pregunta');
  } finally { await s.cerrar(); }
});

test('CA-U24: con una API de permisos fuera de contrato (clave de más, id ajeno, basura, 500), tablero y mis pedidos quedan vacíos y adjunto y entrega dan el 404', async () => {
  const secreto = nuevoSecreto();
  const c = decisorCambiable(DECISOR_MEMORIA);
  const s = await levantar({ decisor: c.decisor });
  try {
    const d = await cargarDatos(s);
    assert.equal((await de(s.puerto, 'carla', '/api/legales/tablero')).status, 200);
    for (const modo of ['clave_de_mas', 'id_ajeno', 'basura', 'error500'] as const satisfies readonly ModoPermisos[]) {
      const falso = await levantarPermisosFalso(modo);
      try {
        c.usar(decisorHttp({ url: falso.url, secreto }));
        await pantallasNegadas(s.puerto, d, modo);
        assert.equal(falso.recibidos.length, 4, modo);
      } finally { await falso.cerrar(); }
    }
  } finally { await s.cerrar(); }
});

test('CA-U25 (real): el listado del tablero y el de mis pedidos llegan a /api/auditoria con id, origen, en, quien, accion y cantidad, sin IDs de pedido; el filtro por pedido no los trae y métricas no los cuenta', async () => {
  const s = await levantarConPermisos();
  try {
    const id = (await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'] ?? '';
    assert.equal((await de(s.puerto, 'carla', '/api/legales/tablero')).status, 200);
    assert.equal((await de(s.puerto, 'laura', '/api/mis-pedidos')).status, 200);
    const todas = await auditoria(s.puerto);
    const l = todas.filter((e) => e.accion === 'listado');
    assert.equal(l.length, 2);
    assert.deepEqual(l.map((e) => e.quien), [{ clase: 'usuario', id: 'carla' }, { clase: 'usuario', id: 'laura' }]);
    for (const e of l) {
      assert.deepEqual(Object.keys(e).sort(), ['accion', 'cantidad', 'en', 'id', 'origen', 'quien']);
      assert.equal(e.origen, 'permisos');
      const cantidad = (e as unknown as { cantidad: number }).cantidad;
      assert.ok(Number.isInteger(cantidad) && cantidad >= 0);
      assert.doesNotMatch(JSON.stringify(e), /P-\d{4}|@/);
    }
    assert.ok(!(await auditoria(s.puerto, id)).some((e) => e.accion === 'listado'));
    const m = json(await de(s.puerto, 'irene', '/api/metricas')) as Record<string, unknown>;
    assert.deepEqual(Object.keys(m).sort(), [
      'accesosDenegados', 'cicloPorRuta', 'colaPorRuta', 'completadosPorPersonaSemana', 'duplicadosDetectados', 'escalamientos', 'incompletosAlIngresar', 'resueltosPorPlantilla',
    ]);
    assert.deepEqual(m['accesosDenegados'], { numerador: 0, denominador: 0, porcentaje: null });
  } finally { await s.cerrar(); }
});

test('CA-U29: iniciar y crearCircuito exigen decisor (typecheck)', () => {
  const nunca = (): void => {
    // @ts-expect-error falta decisor
    void iniciar({ puerto: 0, secreto: 'x', permisos: { leerDesde: () => Promise.reject(new Error('x')) } });
    // @ts-expect-error falta decisor
    crearCircuito({ bandejaDemo: '', permisos: { leerDesde: () => Promise.reject(new Error('x')) } });
  };
  assert.equal(typeof nunca, 'function');
});

async function secuencia(s: { readonly puerto: number }): Promise<string[]> {
  const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
  await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
  const completado = a.json['pedidoId'] ?? '';
  const conAdjunto = (await mandar(s.puerto, 'laura', CORREO_ADJUNTO)).json['pedidoId'] ?? '';
  const incompleto = (await mandar(s.puerto, 'diego', { canal: 'chat', cuerpo: T_DIEGO })).json['pedidoId'] ?? '';
  const quien = await responsableDe(s.puerto, completado);
  await subir(s.puerto, quien, 'eq-1', completado, 'documento final');
  await accion(s.puerto, quien, 'eq-2', 'marcar_listo', completado);
  await accion(s.puerto, quien, 'eq-3', 'completar', completado);
  return [completado, conAdjunto, incompleto];
}
async function huella(s: { readonly puerto: number }, ids: readonly string[]): Promise<string[]> {
  const r: string[] = [];
  for (const u of IDENTIDADES) {
    const rutas = ['/api/legales/tablero', '/api/mis-pedidos', ...ids.flatMap((id) => [`/api/adjuntos/${id}/0`, `/api/entregas/${id}`])];
    for (const ruta of rutas) {
      const x = await de(s.puerto, u, ruta);
      r.push(`${String(u)} ${ruta} ${x.status} ${x.texto}`);
    }
  }
  return r;
}

test('CA-U30 (real): para la misma secuencia, tablero, mis pedidos, adjunto y entrega de las 11 identidades dan lo mismo con la API de permisos real que con las reglas en memoria', async () => {
  const memoria = await levantar();
  const real = await levantarConPermisos();
  try {
    const idsM = await secuencia(memoria);
    const idsR = await secuencia(real);
    assert.deepEqual(idsR, idsM);
    const a = await huella(memoria, idsM);
    const b = await huella(real, idsR);
    assert.equal(a.length, 12 * (2 + 2 * 3));
    assert.deepEqual(b, a);
    assert.ok(a.some((l) => l.includes(' 200 ')), 'hay respuestas 200 que comparar');
  } finally {
    await real.cerrar();
    await memoria.cerrar();
  }
});

test('CA-U33: las consultas que manda app llevan solo usuario y fichas de cinco claves, sin textos trampa, nombres ni bytes de adjuntos', async () => {
  const secreto = nuevoSecreto();
  const c = decisorCambiable(DECISOR_MEMORIA);
  const s = await levantar({ decisor: c.decisor });
  const falso = await levantarPermisosFalso('vacio');
  try {
    const nombre = 'adjunto-trampa-7f3a.txt';
    const bytes = 'bytes-trampa-7f3a';
    const r = await mandar(s.puerto, 'laura', {
      canal: 'correo', asunto: TRAMPAS.asunto, cuerpo: `${TRAMPAS.cuerpo}\nContraparte: Delta SA\nPropósito: renovar el servicio`,
      adjuntos: [{ nombre, tipoMime: 'text/plain', base64: b64(bytes) }],
    });
    assert.equal(r.status, 200);
    const id = r.json['pedidoId'] ?? '';
    c.usar(decisorHttp({ url: falso.url, secreto }));
    for (const u of ['carla', 'pablo', 'julia', 'tomas']) await de(s.puerto, u, '/api/legales/tablero');
    await de(s.puerto, 'laura', '/api/mis-pedidos');
    await de(s.puerto, 'carla', `/api/adjuntos/${id}/0`);
    await de(s.puerto, 'laura', `/api/entregas/${id}`);
    assert.ok(falso.recibidos.length >= 7);
    assert.ok(falso.url.startsWith('http://127.0.0.1:'));
    let lotes = 0; let puntuales = 0;
    for (const cuerpo of falso.recibidos) {
      const k = Object.keys(cuerpo as object).sort().join();
      const fichas = k === 'fichas,usuario' ? (cuerpo as { fichas: object[] }).fichas : k === 'acceso,ficha,usuario' ? [(cuerpo as { ficha: object }).ficha] : undefined;
      assert.ok(fichas !== undefined, `forma inesperada: ${k}`);
      if (k === 'fichas,usuario') lotes += 1; else puntuales += 1;
      for (const f of fichas) assert.deepEqual(Object.keys(f).sort(), ['estado', 'falta', 'id', 'responsable', 'solicitantes']);
      const texto = JSON.stringify(cuerpo);
      for (const prohibido of [TRAMPAS.asunto, TRAMPAS.cuerpo, nombre, bytes, b64(bytes), 'Delta']) assert.ok(!texto.includes(prohibido), prohibido);
    }
    assert.ok(lotes >= 5 && puntuales >= 2, `${lotes} lotes y ${puntuales} puntuales`);
  } finally {
    await falso.cerrar();
    await s.cerrar();
  }
});
