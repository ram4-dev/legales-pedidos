import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { AVISO_CONTENIDO, AVISO_LECTURA } from '../src/consulta.ts';
import { AVISOS_APP, lecturasHttp } from '../src/app-http.ts';
import { TRAMPAS, TRAMPAS_CONTENIDO, contenidoFicticio, depsFicticias, levantar, pedir, sinDate } from './ayudas.ts';
import { SECRETO_TEST, levantarAppFalso, urlCaida } from './app-falso.ts';
import type { ModoApp } from './app-falso.ts';

const PRUEBA_A = '{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}';
const CUERPO_404 = '{"error":"no encontrado"}';
const ruta = (id: string): string => `/pedidos/${id}/estado`;

const cierres: (() => Promise<void>)[] = [];
after(async () => { for (const c of cierres) await c(); });

async function conApp(modo: ModoApp | 'caido' | 'secreto_malo') {
  const app = await levantarAppFalso(SECRETO_TEST);
  cierres.push(app.cerrar);
  if (modo !== 'caido' && modo !== 'secreto_malo') app.modo = modo;
  const url = modo === 'caido' ? await urlCaida() : app.url;
  const d = depsFicticias();
  const { lectura, contenido } = lecturasHttp({ url, secreto: modo === 'secreto_malo' ? 'otro-secreto-0000' : SECRETO_TEST, tiempoMs: 200, avisar: (l) => { d.avisos.push(l); } });
  const s = await levantar({ ...d.deps, lectura, contenido });
  cierres.push(s.cerrar);
  return { app, ...d, ...s };
}

const hechos = async (r: { leerDesde(d: null): Promise<unknown> }) => {
  const l = await r.leerDesde(null) as { hechos: { pedidoId: string; usuario: string | null; accion: string }[] };
  return l.hechos;
};

function igualA404(r: Awaited<ReturnType<typeof pedir>>, ref: Awaited<ReturnType<typeof pedir>>, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.cuerpo, ref.cuerpo, msg);
  assert.deepEqual(sinDate(r.crudos), sinDate(ref.crudos), msg);
  assert.ok(r.crudos.some(([n]) => n.toLowerCase() === 'date'), msg);
}

async function referencia404() {
  const d = depsFicticias();
  const s = await levantar(d.deps);
  cierres.push(s.cerrar);
  const ref = await pedir(s.puerto, { ruta: ruta('P-9999'), headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.cuerpo, CUERPO_404);
  return ref;
}

const FORMAS: readonly (readonly [string, ModoApp | 'caido' | 'secreto_malo', string])[] = [
  ['caído', 'caido', 'api-permisos: app no responde'],
  ['lento', 'lento', 'api-permisos: app tardó de más'],
  ['500', 'error500', 'api-permisos: app rechazó la consulta'],
  ['no es JSON', 'basura', 'api-permisos: respuesta de app fuera de contrato'],
  ['pedido ajeno', 'ajena', AVISOS_APP.fuera_de_contrato],
  ['secreto incorrecto', 'secreto_malo', AVISOS_APP.rechazado],
];

test('CA-H11: con cada falla de app, /estado y /pedidos/{id} dan el 404 de siempre, un hecho denegado y dos avisos fijos', async () => {
  const ref = await referencia404();
  for (const [d, modo, aviso] of FORMAS) {
    const s = await conApp(modo);
    for (const rt of [ruta('P-0003'), '/pedidos/P-0003']) {
      s.avisos.length = 0;
      const antes = (await hechos(s.registro)).length;
      igualA404(await pedir(s.puerto, { ruta: rt, headers: { 'x-user': 'ana' } }), ref, `${d} ${rt}`);
      assert.deepEqual(s.avisos, [aviso, AVISO_LECTURA], `${d} ${rt}`);
      const nuevos = (await hechos(s.registro)).slice(antes);
      assert.deepEqual(nuevos.map((x) => [x.pedidoId, x.usuario, x.accion]), [['P-0003', 'ana', 'acceso_denegado']], `${d} ${rt}`);
    }
  }
});

test('CA-H11: si solo falla el detalle, el responsable recibe el 404 y los avisos de app y de contenido', async () => {
  const ref = await referencia404();
  for (const [d, modo, aviso] of FORMAS) {
    if (modo === 'caido' || modo === 'secreto_malo') continue;   // tumban también la ficha: los cubre el test anterior
    const s = await conApp('normal');
    s.app.modoDetalle = modo;
    igualA404(await pedir(s.puerto, { ruta: '/pedidos/P-0004', headers: { 'x-user': 'carla' } }), ref, d);
    assert.deepEqual(s.avisos, [aviso, AVISO_CONTENIDO], d);
    assert.deepEqual((await hechos(s.registro)).map((h) => [h.pedidoId, h.usuario, h.accion]), [['P-0004', 'carla', 'acceso_permitido']], d);
  }
});

test('CA-H12: las claves trampa de la ficha y el detalle de app no salen en las respuestas ni en los hechos', async () => {
  const s = await conApp('trampa');
  const cuerpos: string[] = [];
  for (const rt of [ruta('P-0003'), '/pedidos/P-0003']) {
    const r = await pedir(s.puerto, { ruta: rt, headers: { 'x-user': 'ana' } });
    assert.equal(r.status, 200, rt);
    assert.equal(r.cuerpo, PRUEBA_A, rt);
    cuerpos.push(r.cuerpo);
  }
  for (const rt of [ruta('P-0004'), '/pedidos/P-0004']) {
    const r = await pedir(s.puerto, { ruta: rt, headers: { 'x-user': 'carla' } });
    assert.equal(r.status, 200, rt);
    cuerpos.push(r.cuerpo);
    if (rt === '/pedidos/P-0004') assert.deepEqual(Object.keys(JSON.parse(r.cuerpo) as object).sort(), ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable']);
  }
  const todo = [...cuerpos, JSON.stringify(await hechos(s.registro)), ...s.avisos].join('\n');
  for (const t of [...Object.values(TRAMPAS), ...Object.values(TRAMPAS_CONTENIDO)]) assert.ok(!todo.includes(t), t);
  assert.ok(!todo.includes('solicitantes'));
  assert.ok(!todo.includes('@empresa.test'));
});

const USUARIOS: readonly (string | undefined)[] = ['ana', 'beto', 'carla', 'julia', 'laura', undefined, 'zoe'];
const IDS = ['P-0003', 'P-0004', 'P-9999'];
const RUTAS = (id: string): string[] => [ruta(id), `/pedidos/${id}`];

test('CA-H13: con app falso, las rutas públicas responden igual que con lecturas en memoria para cada usuario y pedido', async () => {
  const memoria = depsFicticias({ contenido: contenidoFicticio() });
  const m = await levantar(memoria.deps);
  cierres.push(m.cerrar);
  const h = await conApp('normal');
  for (const u of USUARIOS) for (const id of IDS) for (const rt of RUTAS(id)) {
    const headers = u === undefined ? undefined : { 'x-user': u };
    const a = await pedir(m.puerto, { ruta: rt, headers });
    const b = await pedir(h.puerto, { ruta: rt, headers });
    const msg = `${u ?? 'sin X-User'} ${rt}`;
    assert.equal(b.status, a.status, msg);
    assert.equal(b.cuerpo, a.cuerpo, msg);
    assert.deepEqual(sinDate(b.crudos), sinDate(a.crudos), msg);
  }
  assert.deepEqual(h.avisos, []);
});

test('CA-H13: /estado y los roles sin contenido piden solo la ficha; el detalle se pide solo para el responsable', async () => {
  const h = await conApp('normal');
  for (const u of USUARIOS) for (const id of IDS) for (const rt of RUTAS(id)) {
    await pedir(h.puerto, { ruta: rt, headers: u === undefined ? undefined : { 'x-user': u } });
  }
  const detalles = h.app.recibidas.filter((r) => r.ruta.endsWith('/detalle'));
  assert.deepEqual(detalles.map((r) => r.ruta), ['/interno/pedidos/P-0004/detalle']);
  assert.ok(h.app.recibidas.filter((r) => !r.ruta.endsWith('/detalle')).every((r) => r.ruta.endsWith('/ficha')));
  // carla sola, en /estado: solo ficha
  const solo = await conApp('normal');
  await pedir(solo.puerto, { ruta: ruta('P-0004'), headers: { 'x-user': 'carla' } });
  assert.deepEqual(solo.app.recibidas.map((r) => r.ruta), ['/interno/pedidos/P-0004/ficha']);
});
