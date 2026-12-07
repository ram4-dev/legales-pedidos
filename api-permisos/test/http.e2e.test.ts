import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { FICHAS } from '../../app/src/contrato/index.ts';
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
import { AVISO_INESPERADO } from '../src/http.ts';
import { AVISO_LECTURA } from '../src/consulta.ts';
import { lecturaEnMemoria } from '../src/lectura-memoria.ts';
import { SECRETO_TEST, levantarAppFalso } from './app-falso.ts';
import { DETALLE_P0004, TRAMPAS, contenidoFicticio, depsFicticias, levantar, pedir, sinDate } from './ayudas.ts';

const PRUEBA_A = '{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}';
const CUERPO_404 = '{"error":"no encontrado"}';
const CUATRO = ['estado', 'falta', 'id', 'responsable'];
const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const ruta = (id: string): string => `/pedidos/${id}/estado`;

const cierres: (() => Promise<void>)[] = [];
after(async () => { for (const c of cierres) await c(); });
async function servidor(extra: Parameters<typeof depsFicticias>[0] = {}) {
  const d = depsFicticias(extra);
  const s = await levantar(d.deps);
  cierres.push(s.cerrar);
  return { ...d, ...s };
}
const hechos = async (r: { leerDesde(d: null): Promise<unknown> }) => {
  const l = await r.leerDesde(null) as { hechos: { pedidoId: string; usuario: string | null; accion: string }[] };
  return l.hechos;
};
async function referencia404(puerto: number) {
  const ref = await pedir(puerto, { ruta: ruta('P-9999'), headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.cuerpo, CUERPO_404);
  return ref;
}
function igualA404(r: Awaited<ReturnType<typeof pedir>>, ref: Awaited<ReturnType<typeof pedir>>, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.cuerpo, ref.cuerpo, msg);
  assert.deepEqual(sinDate(r.crudos), sinDate(ref.crudos), msg);
  assert.ok(r.crudos.some(([n]) => n.toLowerCase() === 'date'), msg);
}

test('CA-H16: npm start con entorno arranca contra app, imprime la URL y responde la Prueba A', async () => {
  const app = await levantarAppFalso(SECRETO_TEST);
  cierres.push(app.cerrar);
  const hijo = spawn(process.execPath, [MAIN], { env: { ...process.env, PUERTO: '0', URL_APP: app.url, SECRETO_SERVICIOS: SECRETO_TEST }, stdio: ['ignore', 'pipe', 'pipe'] });
  const salio = new Promise<void>((resolver) => { hijo.once('exit', () => { resolver(); }); });
  try {
    const linea = await new Promise<string>((resolver, rechazar) => {
      let acumulado = '';
      hijo.stdout.on('data', (t: Buffer) => {
        acumulado += t.toString('utf8');
        if (acumulado.includes('\n')) resolver(acumulado.split('\n')[0] ?? '');
      });
      hijo.once('exit', () => { rechazar(new Error('terminó antes de escuchar')); });
    });
    const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(linea);
    assert.ok(m !== null, linea);
    assert.equal(linea, `api-permisos escuchando en http://127.0.0.1:${m[1]}`);
    const r = await pedir(Number(m[1]), { ruta: ruta('P-0003'), headers: { 'x-user': 'ana' } });
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo, PRUEBA_A);
  } finally {
    hijo.kill();
    await salio;
  }
});

test('CA-P4: con PUERTO inválido termina con código 1 y un mensaje fijo, sin escuchar', () => {
  for (const p of ['abc', '65536', '-1', '']) {
    const r = spawnSync(process.execPath, [MAIN], { env: { ...process.env, PUERTO: p }, encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 1, p);
    assert.equal(r.stderr.trim(), 'api-permisos: PUERTO inválido', p);
    assert.equal(r.stdout, '', p);
  }
});

test('CA-P5: Prueba A por HTTP: ana en P-0003 recibe 200 con exactamente {id, estado, responsable, falta}', async () => {
  const s = await servidor();
  const r = await pedir(s.puerto, { ruta: ruta('P-0003'), headers: { 'x-user': 'ana' } });
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo, PRUEBA_A);
  assert.deepEqual(Object.keys(JSON.parse(r.cuerpo) as object).sort(), CUATRO);
});

test('CA-P6: Prueba B por HTTP: beto en P-0003 y en P-9999 reciben el mismo status, cuerpo y headers salvo date, y date está en ambas', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  const b = await pedir(s.puerto, { ruta: ruta('P-0003'), headers: { 'x-user': 'beto' } });
  igualA404(b, ref, 'beto');
});

test('CA-P7: sin X-User, zoe, Ana, dos X-User y ana en P-0004 reciben el mismo 404 que P-9999', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  const casos: [string, Record<string, string | string[]> | undefined][] = [
    ['P-0003', undefined], ['P-0003', { 'x-user': 'zoe' }], ['P-0003', { 'x-user': 'Ana' }],
    ['P-0003', { 'x-user': ['ana', 'beto'] }], ['P-0004', { 'x-user': 'ana' }],
  ];
  for (const [id, headers] of casos) igualA404(await pedir(s.puerto, { ruta: ruta(id), headers }), ref, `${id} ${JSON.stringify(headers)}`);
});

test('CA-P8: por HTTP, los cuatro roles reciben exactamente sus claves', async () => {
  const s = await servidor();
  const tabla: [string, string, number, string[]][] = [
    ['ana', 'P-0003', 200, CUATRO], ['beto', 'P-0003', 404, ['error']],
    ['carla', 'P-0004', 200, CUATRO], ['julia', 'P-0004', 200, CUATRO],
  ];
  for (const [u, id, status, claves] of tabla) {
    const r = await pedir(s.puerto, { ruta: ruta(id), headers: { 'x-user': u } });
    assert.equal(r.status, status, u);
    assert.deepEqual(Object.keys(JSON.parse(r.cuerpo) as object).sort(), claves, u);
  }
});

test('CA-P10: IDs mal formados, otras rutas y otros métodos reciben el mismo 404 sin dejar hecho', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  const antes = (await hechos(s.registro)).length;
  const h = { 'x-user': 'ana' };
  const casos: [string, string][] = [
    ['GET', '/pedidos/P-001/estado'], ['GET', '/pedidos/P%2D0003/estado'], ['GET', '//pedidos/P-0003/estado'],
    ['GET', '/pedidos/P-0003/estado/'], ['GET', '/pedidos/P-0003/'], ['GET', '/pedidos/P-0003/contenido'], ['GET', '/'],
    ['POST', ruta('P-0003')], ['PUT', ruta('P-0003')], ['DELETE', ruta('P-0003')],
    ['POST', '/pedidos/P-0003'], ['PUT', '/pedidos/P-0003'], ['DELETE', '/pedidos/P-0003'],
  ];
  for (const [metodo, rt] of casos) igualA404(await pedir(s.puerto, { metodo, ruta: rt, headers: h }), ref, `${metodo} ${rt}`);
  assert.equal((await hechos(s.registro)).length, antes);
});

test('CA-P10: HEAD sobre /pedidos/{id} y /estado recibe 404 sin cuerpo ni hecho', async () => {
  const s = await servidor();
  for (const rt of ['/pedidos/P-0003', ruta('P-0003')]) {
    const head = await pedir(s.puerto, { metodo: 'HEAD', ruta: rt, headers: { 'x-user': 'ana' } });
    assert.equal(head.status, 404, rt);
    assert.equal(head.cuerpo, '', rt);
  }
  assert.equal((await hechos(s.registro)).length, 0);
});

test('CA-P10: HEAD recibe 404 sin cuerpo ni hecho, y la query se ignora', async () => {
  const s = await servidor();
  const head = await pedir(s.puerto, { metodo: 'HEAD', ruta: ruta('P-0003'), headers: { 'x-user': 'ana' } });
  assert.equal(head.status, 404);
  assert.equal(head.cuerpo, '');
  assert.equal((await hechos(s.registro)).length, 0);
  const q = await pedir(s.puerto, { ruta: `${ruta('P-0003')}?x=1`, headers: { 'x-user': 'ana' } });
  assert.equal(q.status, 200);
  assert.equal(q.cuerpo, PRUEBA_A);
});

test('CA-P11: 200 y 404 llevan content-type json utf-8, content-length exacto y cache-control no-store, sin transfer-encoding', async () => {
  const s = await servidor();
  for (const [u, id] of [['ana', 'P-0003'], ['beto', 'P-0003']] as const) {
    const r = await pedir(s.puerto, { ruta: ruta(id), headers: { 'x-user': u } });
    const h = new Map(r.crudos.map(([n, v]) => [n.toLowerCase(), v]));
    assert.equal(h.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(h.get('content-length'), String(Buffer.byteLength(r.cuerpo)));
    assert.equal(h.get('cache-control'), 'no-store');
    assert.equal(h.has('transfer-encoding'), false);
  }
});

test('CA-P12: por HTTP, una lectura que falla da el mismo 404 que un ID inexistente', async () => {
  const lectura: LecturaEstado = { ficha: async () => { throw new Error(TRAMPAS.error); } };
  const s = await servidor({ lectura });
  const ref = await referencia404(s.puerto);
  igualA404(await pedir(s.puerto, { ruta: ruta('P-0003'), headers: { 'x-user': 'ana' } }), ref, 'ana');
  assert.ok(s.avisos.length > 0 && s.avisos.every((a) => a === AVISO_LECTURA));
});

test('CA-P14: un error al serializar da el mismo 404, una línea fija, y la request siguiente responde 200', async () => {
  let rota = true;
  const normal = lecturaEnMemoria(Object.values(FICHAS));
  const lectura: LecturaEstado = {
    ficha: async (id) => (rota && id === 'P-0003' ? ({ ...FICHAS.en_triage, falta: [1n] } as unknown as FichaEstado) : normal.ficha(id)),
  };
  const s = await servidor({ lectura });
  const ref = await referencia404(s.puerto);
  igualA404(await pedir(s.puerto, { ruta: ruta('P-0003'), headers: { 'x-user': 'ana' } }), ref, 'serialización');
  assert.deepEqual(s.avisos, [AVISO_INESPERADO]);
  assert.deepEqual((await hechos(s.registro)).map((h) => h.accion), ['acceso_denegado', 'acceso_permitido']);   // el primero es la referencia P-9999
  rota = false;
  const ok = await pedir(s.puerto, { ruta: ruta('P-0003'), headers: { 'x-user': 'ana' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.cuerpo, PRUEBA_A);
});

test('CA-P16: por HTTP, el hecho de cada consulta ya está registrado cuando llega la respuesta', async () => {
  const s = await servidor();
  const tabla: [Record<string, string> | undefined, string, string | null, string][] = [
    [{ 'x-user': 'ana' }, 'P-0003', 'ana', 'acceso_permitido'],
    [{ 'x-user': 'beto' }, 'P-0003', 'beto', 'acceso_denegado'],
    [{ 'x-user': 'beto' }, 'P-9999', 'beto', 'acceso_denegado'],
    [undefined, 'P-0003', null, 'acceso_denegado'],
    [{ 'x-user': 'zoe' }, 'P-0003', null, 'acceso_denegado'],
  ];
  let n = 0;
  for (const [headers, id, usuario, accion] of tabla) {
    await pedir(s.puerto, { ruta: ruta(id), headers });
    n += 1;
    const hs = await hechos(s.registro);
    assert.equal(hs.length, n);
    assert.deepEqual(hs.at(-1), { id: `permisos:${n}`, origen: 'permisos', en: '2026-12-06T12:00:00.000Z', pedidoId: id, usuario, accion });
  }
});

test('CA-P19: X-Rol, ?rol= y ?campos= no cambian la respuesta, y ninguna respuesta trae rol, campos ni permisos', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  const pistas = { 'x-rol': 'legales' };
  const q = '?rol=legales_responsable&campos=contenido';
  igualA404(await pedir(s.puerto, { ruta: ruta('P-0003') + q, headers: { 'x-user': 'beto', ...pistas } }), ref, 'beto');
  const a = await pedir(s.puerto, { ruta: ruta('P-0003') + q, headers: { 'x-user': 'ana', ...pistas } });
  assert.equal(a.status, 200);
  assert.equal(a.cuerpo, PRUEBA_A);
  for (const clave of ['rol', 'campos', 'permisos']) assert.ok(!(clave in (JSON.parse(a.cuerpo) as object)));
});

test('CA-P20: escuchar abre el puerto solo en 127.0.0.1', async () => {
  const s = await servidor();
  assert.equal((s.servidor.address() as AddressInfo).address, '127.0.0.1');
});

const rutaPedido = (id: string): string => `/pedidos/${id}`;

test('CA-F22: GET /pedidos/{id} por HTTP sigue la tabla de 05 §3.3', async () => {
  const s = await servidor({ contenido: contenidoFicticio() });
  const esperado: [string, number, string[]][] = [
    ['carla', 200, ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable']],
    ['laura', 200, CUATRO], ['sofia', 200, CUATRO], ['pablo', 200, CUATRO],
    ['beto', 404, ['error']], ['irene', 404, ['error']], ['martin', 404, ['error']], ['nadie', 404, ['error']],
  ];
  for (const [u, status, claves] of esperado) {
    const r = await pedir(s.puerto, { ruta: rutaPedido('P-0004'), headers: { 'x-user': u } });
    assert.equal(r.status, status, u);
    assert.deepEqual(Object.keys(JSON.parse(r.cuerpo)).sort(), claves, u);
  }
  const sin = await pedir(s.puerto, { ruta: rutaPedido('P-0004') });
  assert.equal(sin.cuerpo, CUERPO_404);
  const carla = await pedir(s.puerto, { ruta: rutaPedido('P-0004'), headers: { 'x-user': 'carla' } });
  assert.deepEqual(JSON.parse(carla.cuerpo).contenido, DETALLE_P0004.contenido);
  assert.deepEqual(JSON.parse(carla.cuerpo).adjuntos, DETALLE_P0004.adjuntos);
});

test('CA-F22: el 404 de un pedido denegado es idéntico al de P-9999 y deja un hecho por consulta', async () => {
  const s = await servidor({ contenido: contenidoFicticio() });
  const ref = await pedir(s.puerto, { ruta: rutaPedido('P-9999'), headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.cuerpo, CUERPO_404);
  for (const u of ['beto', 'irene']) igualA404(await pedir(s.puerto, { ruta: rutaPedido('P-0004'), headers: { 'x-user': u } }), ref, u);
  igualA404(await pedir(s.puerto, { ruta: rutaPedido('P-0004') }), ref, 'sin X-User');
  const h = await hechos(s.registro);
  assert.equal(h.length, 4);
  assert.ok(h.every((x) => x.accion === 'acceso_denegado'));
});

test('CA-F25: por HTTP, una fuente de contenido que falla da el 404 único y una sola línea fija', async () => {
  const s = await servidor({ contenido: { detalle: async () => { throw new Error(TRAMPAS.error); } } });
  const ref = await pedir(s.puerto, { ruta: rutaPedido('P-9999'), headers: { 'x-user': 'beto' } });
  igualA404(await pedir(s.puerto, { ruta: rutaPedido('P-0004'), headers: { 'x-user': 'carla' } }), ref, 'carla');
  assert.deepEqual(s.avisos, ['api-permisos: falló la lectura de contenido']);
});

test('CA-F23: /estado por HTTP sigue con cuatro claves para el responsable aunque haya fuente', async () => {
  const s = await servidor({ contenido: contenidoFicticio() });
  const r = await pedir(s.puerto, { ruta: ruta('P-0004'), headers: { 'x-user': 'carla' } });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(r.cuerpo)).sort(), CUATRO);
});
