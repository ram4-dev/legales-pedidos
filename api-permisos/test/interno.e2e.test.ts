import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { FICHAS } from '../../app/src/contrato/index.ts';
import { secretoValido } from '../src/http.ts';
import { contenidoFicticio, depsFicticias, levantar, pedir, sinDate } from './ayudas.ts';
import { SECRETO_TEST } from './app-falso.ts';

const CUERPO_404 = '{"error":"no encontrado"}';
const RUTA = '/interno/permisos/hechos';
const H = { 'x-secreto-servicio': SECRETO_TEST };

const cierres: (() => Promise<void>)[] = [];
after(async () => { for (const c of cierres) await c(); });

async function servidor(conInterno: boolean) {
  const d = depsFicticias({ contenido: contenidoFicticio() });
  await d.registro.registrar({ pedidoId: 'P-0003', usuario: 'ana', accion: 'acceso_permitido' });
  await d.registro.registrar({ pedidoId: 'P-0003', usuario: null, accion: 'acceso_denegado' });
  await d.registro.registrar({ pedidoId: 'P-0004', usuario: 'carla', accion: 'acceso_permitido' });
  const s = await levantar(conInterno ? { ...d.deps, interno: { secreto: SECRETO_TEST, hechos: d.registro } } : d.deps);
  cierres.push(s.cerrar);
  return { ...d, ...s };
}
type Recibido = Awaited<ReturnType<typeof pedir>>;
const cabecera = (r: Recibido, nombre: string): string | undefined => r.crudos.find(([n]) => n.toLowerCase() === nombre)?.[1];
async function referencia404(puerto: number): Promise<Recibido> {
  const ref = await pedir(puerto, { ruta: '/pedidos/P-9999/estado', headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.cuerpo, CUERPO_404);
  return ref;
}
function igualA404(r: Recibido, ref: Recibido, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.cuerpo, ref.cuerpo, msg);
  assert.deepEqual(sinDate(r.crudos), sinDate(ref.crudos), msg);
  assert.ok(r.crudos.some(([n]) => n.toLowerCase() === 'date'), msg);
}

test('CA-H17: con el secreto, el endpoint de hechos devuelve leerDesde como JSON con los headers de siempre', async () => {
  const s = await servidor(true);
  const antes = JSON.stringify(await s.registro.leerDesde(null));
  const r = await pedir(s.puerto, { ruta: RUTA, headers: H });
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo, antes);
  assert.equal(cabecera(r, 'content-type'), 'application/json; charset=utf-8');
  assert.equal(cabecera(r, 'content-length'), String(Buffer.byteLength(r.cuerpo)));
  assert.equal(cabecera(r, 'cache-control'), 'no-store');
  assert.equal(JSON.stringify(await s.registro.leerDesde(null)), antes, 'leer no deja un hecho nuevo');
  assert.deepEqual(s.avisos, []);
});

test('CA-H17: desde en la query: codificado, sin novedades, vacío, de otro origen, posterior al último y repetido', async () => {
  const s = await servidor(true);
  const leer = async (q: string): Promise<unknown> => {
    const r = await pedir(s.puerto, { ruta: `${RUTA}${q}`, headers: H });
    assert.equal(r.status, 200, q);
    return JSON.parse(r.cuerpo);
  };
  const ids = (l: unknown): string[] => (l as { hechos: { id: string }[] }).hechos.map((h) => h.id);
  const codificado = await leer('?desde=permisos%3A1');
  assert.deepEqual(ids(codificado), ['permisos:2', 'permisos:3']);
  assert.equal((codificado as { cursor: string }).cursor, 'permisos:3');
  const sinNovedades = await leer('?desde=permisos:3');
  assert.deepEqual(sinNovedades, { clase: 'ok', hechos: [], cursor: 'permisos:3' });
  for (const q of ['?desde=', '?desde=permisos:9', '?desde=intake:1']) assert.deepEqual(await leer(q), { clase: 'cursor_invalido' }, q);
  assert.deepEqual(ids(await leer('?desde=permisos:2&desde=permisos:9')), ['permisos:3']);
  assert.deepEqual(ids(await leer('?otra=x&desde=permisos:2')), ['permisos:3']);
  assert.deepEqual(ids(await leer('?otra=x')), ['permisos:1', 'permisos:2', 'permisos:3']);
  assert.deepEqual(ids(await s.registro.leerDesde(null)), ['permisos:1', 'permisos:2', 'permisos:3']);
  assert.deepEqual(s.avisos, []);
});

test('CA-H18: sin secreto, con uno incorrecto, vacío o repetido, con otro método o en una ruta casi igual, el endpoint da el 404 de siempre sin hecho ni aviso', async () => {
  const s = await servidor(true);
  const ref = await referencia404(s.puerto);
  const antes = JSON.stringify(await s.registro.leerDesde(null));
  const mismoLargo = 'x'.repeat(SECRETO_TEST.length);
  const casos: readonly (readonly [string, string, string, Record<string, string | string[]> | undefined])[] = [
    ['sin header', 'GET', RUTA, undefined],
    ['mismo largo', 'GET', RUTA, { 'x-secreto-servicio': mismoLargo }],
    ['otro largo', 'GET', RUTA, { 'x-secreto-servicio': `${SECRETO_TEST}-mas` }],
    ['prefijo', 'GET', RUTA, { 'x-secreto-servicio': SECRETO_TEST.slice(0, -1) }],
    ['vacío', 'GET', RUTA, { 'x-secreto-servicio': '' }],
    ['repetido', 'GET', RUTA, { 'x-secreto-servicio': [SECRETO_TEST, 'otro'] }],
    ['POST', 'POST', RUTA, H], ['PUT', 'PUT', RUTA, H], ['DELETE', 'DELETE', RUTA, H],
    ['barra final', 'GET', `${RUTA}/`, H], ['ruta casi igual', 'GET', `${RUTA}x`, H],
    ['otro prefijo', 'GET', '/interno/permisos', H],
  ];
  for (const [d, metodo, ruta, headers] of casos) {
    igualA404(await pedir(s.puerto, { metodo, ruta, headers }), ref, d);
  }
  const head = await pedir(s.puerto, { metodo: 'HEAD', ruta: RUTA, headers: H });
  assert.equal(head.status, 404);
  assert.equal(head.cuerpo, '');
  assert.equal(JSON.stringify(await s.registro.leerDesde(null)), antes);
  assert.deepEqual(s.avisos, []);
});

test('CA-H19: secretoValido acepta solo el texto idéntico y rechaza undefined, listas, vacío y otros largos sin lanzar', () => {
  assert.equal(secretoValido(SECRETO_TEST, SECRETO_TEST), true);
  assert.equal(secretoValido('s', 's'), true);
  for (const r of [undefined, [SECRETO_TEST], [], '', 'x'.repeat(SECRETO_TEST.length), `${SECRETO_TEST}x`, SECRETO_TEST.slice(1)]) {
    assert.equal(secretoValido(r, SECRETO_TEST), false, JSON.stringify(r));
  }
  assert.equal(secretoValido('', ''), true);
  assert.equal(secretoValido(SECRETO_TEST, ''), false);
});

test('CA-H21: sin interno en Dependencias, el endpoint de hechos da el 404 aun con secreto y las rutas públicas responden como antes', async () => {
  const s = await servidor(false);
  const ref = await referencia404(s.puerto);
  const antes = JSON.stringify(await s.registro.leerDesde(null));
  igualA404(await pedir(s.puerto, { ruta: RUTA, headers: H }), ref, 'con secreto');
  igualA404(await pedir(s.puerto, { ruta: RUTA }), ref, 'sin secreto');
  assert.equal(JSON.stringify(await s.registro.leerDesde(null)), antes);
  const a = await pedir(s.puerto, { ruta: '/pedidos/P-0003/estado', headers: { 'x-user': 'ana' } });
  assert.equal(a.status, 200);
  assert.equal(a.cuerpo, '{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}');
  const c = await pedir(s.puerto, { ruta: '/pedidos/P-0004', headers: { 'x-user': 'carla' } });
  assert.equal(c.status, 200);
  assert.equal((JSON.parse(c.cuerpo) as { id: string }).id, FICHAS.en_plantilla.id);
  assert.deepEqual(s.avisos, []);
});
