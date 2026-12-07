import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { CABECERA_FIRMA, FICHAS, RUTA_HECHOS, firmarPedido } from '../../app/src/contrato/index.ts';
import { contenidoFicticio, depsFicticias, levantar, pedir, sinDate } from './ayudas.ts';
import { SECRETO_TEST } from './app-falso.ts';

const CUERPO_404 = '{"error":"no encontrado"}';
const RUTA = RUTA_HECHOS;
const ahora = (): number => Math.floor(Date.now() / 1000);
async function firmado(ruta: string, o: { metodo?: string; t?: number; secreto?: string } = {}): Promise<Record<string, string>> {
  return { [CABECERA_FIRMA]: await firmarPedido(o.secreto ?? SECRETO_TEST, o.metodo ?? 'GET', ruta, o.t ?? ahora()) };
}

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

test('CA-H17: con firma válida, el endpoint de hechos devuelve leerDesde como JSON con los headers de siempre', async () => {
  const s = await servidor(true);
  const antes = JSON.stringify(await s.registro.leerDesde(null));
  const r = await pedir(s.puerto, { ruta: RUTA, headers: await firmado(RUTA) });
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
    const r = await pedir(s.puerto, { ruta: `${RUTA}${q}`, headers: await firmado(`${RUTA}${q}`) });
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

test('CA-H17: la misma firma reusada para la misma ruta dentro de la ventana vuelve a dar 200', async () => {
  const s = await servidor(true);
  const h = await firmado(RUTA);
  const a = await pedir(s.puerto, { ruta: RUTA, headers: h });
  const b = await pedir(s.puerto, { ruta: RUTA, headers: h });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(b.cuerpo, a.cuerpo);
  assert.deepEqual(s.avisos, []);
});

test('CA-H18: sin firma, mal formada, repetida, de otro secreto, ruta o método, vencida o del futuro, con el header viejo o en una ruta casi igual, el endpoint da el 404 de siempre sin hecho ni aviso', async () => {
  const s = await servidor(true);
  const ref = await referencia404(s.puerto);
  const antes = JSON.stringify(await s.registro.leerDesde(null));
  const valida = (await firmado(RUTA))[CABECERA_FIRMA] ?? '';
  const Q = `${RUTA}?desde=permisos%3A1`;
  const casos: readonly (readonly [string, string, string, Record<string, string | string[]> | undefined])[] = [
    ['sin header', 'GET', RUTA, undefined],
    ['header vacío', 'GET', RUTA, { [CABECERA_FIRMA]: '' }],
    ['header viejo', 'GET', RUTA, { 'x-secreto-servicio': SECRETO_TEST }],
    ['mayúsculas', 'GET', RUTA, { [CABECERA_FIRMA]: valida.toUpperCase() }],
    ['f de 63', 'GET', RUTA, { [CABECERA_FIRMA]: valida.slice(0, -1) }],
    ['repetida', 'GET', RUTA, { [CABECERA_FIRMA]: [valida, valida] }],
    ['otro secreto', 'GET', RUTA, await firmado(RUTA, { secreto: 'secreto-incorrecto' })],
    ['firma de la ruta sin query mandada con query', 'GET', Q, await firmado(RUTA)],
    ['firma con query mandada sin query', 'GET', RUTA, await firmado(Q)],
    ['firma de otra ruta', 'GET', RUTA, await firmado('/interno/pedidos/P-0003/ficha')],
    ['vencida', 'GET', RUTA, await firmado(RUTA, { t: ahora() - 65 })],
    ['del futuro', 'GET', RUTA, await firmado(RUTA, { t: ahora() + 65 })],
    ['POST con firma de GET', 'POST', RUTA, await firmado(RUTA)], ['PUT con firma de GET', 'PUT', RUTA, await firmado(RUTA)], ['DELETE con firma de GET', 'DELETE', RUTA, await firmado(RUTA)],
    ['POST con firma de POST', 'POST', RUTA, await firmado(RUTA, { metodo: 'POST' })], ['PUT con firma de PUT', 'PUT', RUTA, await firmado(RUTA, { metodo: 'PUT' })], ['DELETE con firma de DELETE', 'DELETE', RUTA, await firmado(RUTA, { metodo: 'DELETE' })],
    ['barra final', 'GET', `${RUTA}/`, await firmado(`${RUTA}/`)], ['ruta casi igual', 'GET', `${RUTA}x`, await firmado(`${RUTA}x`)],
    ['otro prefijo', 'GET', '/interno/permisos', await firmado('/interno/permisos')],
  ];
  for (const [d, metodo, ruta, headers] of casos) {
    igualA404(await pedir(s.puerto, { metodo, ruta, headers }), ref, d);
  }
  const head = await pedir(s.puerto, { metodo: 'HEAD', ruta: RUTA, headers: await firmado(RUTA, { metodo: 'HEAD' }) });
  assert.equal(head.status, 404);
  assert.equal(head.cuerpo, '');
  assert.equal(JSON.stringify(await s.registro.leerDesde(null)), antes);
  assert.deepEqual(s.avisos, []);
});

test('CA-H18: una firma de hace 55 s o para dentro de 55 s da 200', async () => {
  const s = await servidor(true);
  for (const t of [ahora() - 55, ahora() + 55]) {
    const r = await pedir(s.puerto, { ruta: RUTA, headers: await firmado(RUTA, { t }) });
    assert.equal(r.status, 200, String(t));
  }
  assert.deepEqual(s.avisos, []);
});

test('CA-H21: sin interno en Dependencias, el endpoint de hechos da el 404 aun con firma válida y las rutas públicas responden como antes', async () => {
  const s = await servidor(false);
  const ref = await referencia404(s.puerto);
  const antes = JSON.stringify(await s.registro.leerDesde(null));
  igualA404(await pedir(s.puerto, { ruta: RUTA, headers: await firmado(RUTA) }), ref, 'con firma válida');
  igualA404(await pedir(s.puerto, { ruta: RUTA }), ref, 'sin firma');
  assert.equal(JSON.stringify(await s.registro.leerDesde(null)), antes);
  const a = await pedir(s.puerto, { ruta: '/pedidos/P-0003/estado', headers: { 'x-user': 'ana' } });
  assert.equal(a.status, 200);
  assert.equal(a.cuerpo, '{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}');
  const c = await pedir(s.puerto, { ruta: '/pedidos/P-0004', headers: { 'x-user': 'carla' } });
  assert.equal(c.status, 200);
  assert.equal((JSON.parse(c.cuerpo) as { id: string }).id, FICHAS.en_plantilla.id);
  assert.deepEqual(s.avisos, []);
});
