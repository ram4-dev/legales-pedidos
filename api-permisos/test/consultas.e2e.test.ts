import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import {
  CABECERA_FIRMA, RUTA_ACCESO, RUTA_CAMPOS, RUTA_HECHOS, RUTA_VISIBLES, TOPE_CONSULTA, firmarConCuerpo, firmarPedido,
} from '../../contrato/src/index.ts';
import type { FichaEstado } from '../../contrato/src/index.ts';
import { leerCuerpo } from '../src/cuerpo.ts';
import { FICHAS, SECRETO_TEST, depsFicticias, levantar, pedir, sinDate } from './ayudas.ts';
import { decidirVisibles } from '../src/reglas.ts';
import { personaPorId } from '../src/personas.ts';

const CUERPO_404 = '{"error":"no encontrado"}';
const AVISO_FUERA = 'api-permisos: consulta interna fuera de contrato';
const ahora = (): number => Math.floor(Date.now() / 1000);
const enBytes = (v: unknown): Buffer => Buffer.from(JSON.stringify(v), 'utf8');

async function firmadoV2(ruta: string, cuerpo: Uint8Array, o: { metodo?: string; t?: number; secreto?: string } = {}): Promise<Record<string, string>> {
  return { [CABECERA_FIRMA]: await firmarConCuerpo(o.secreto ?? SECRETO_TEST, o.metodo ?? 'POST', ruta, cuerpo, o.t ?? ahora()) };
}

const cierres: (() => Promise<void>)[] = [];
after(async () => { for (const c of cierres) await c(); });

async function servidor(conInterno = true) {
  const d = depsFicticias();
  const s = await levantar(conInterno ? { ...d.deps, interno: { secreto: SECRETO_TEST, hechos: d.registro } } : d.deps);
  cierres.push(s.cerrar);
  return { ...d, ...s };
}
type Recibido = Awaited<ReturnType<typeof pedir>>;
const cabecera = (r: Recibido, nombre: string): string | undefined => r.crudos.find(([n]) => n.toLowerCase() === nombre)?.[1];
// El 404 de siempre, sacado de un servidor aparte para no dejar hechos en el que se prueba.
async function referencia404(_puerto: number): Promise<Recibido> {
  const aparte = await levantar(depsFicticias().deps);
  cierres.push(aparte.cerrar);
  const ref = await pedir(aparte.puerto, { ruta: '/pedidos/P-9999/estado', headers: { 'x-user': 'beto' } });
  assert.equal(ref.status, 404);
  assert.equal(ref.cuerpo, CUERPO_404);
  return ref;
}
function igualA404(r: Recibido, ref: Recibido, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.cuerpo, ref.cuerpo, msg);
  assert.deepEqual(sinDate(r.crudos), sinDate(ref.crudos), msg);
}
const post = async (puerto: number, ruta: string, cuerpo: Uint8Array, o: { metodo?: string; t?: number; secreto?: string } = {}): Promise<Recibido> =>
  pedir(puerto, { metodo: 'POST', ruta, headers: { ...(await firmadoV2(ruta, cuerpo, o)), 'content-type': 'application/json' }, cuerpo });
const hechos = async (s: Awaited<ReturnType<typeof servidor>>): Promise<readonly unknown[]> => {
  const l = await s.registro.leerDesde(null);
  return l.clase === 'ok' ? l.hechos : [];
};

const LOTE = { usuario: 'carla', fichas: [FICHAS.en_plantilla, FICHAS.en_redaccion] };
const ACCESO = { acceso: 'adjunto', usuario: 'carla', ficha: FICHAS.en_plantilla };
const CAMPOS = { usuario: 'laura', pedidoId: FICHAS.en_plantilla.id, ficha: FICHAS.en_plantilla };

test('CA-U11: con firma v2 válida, visibles responde las decisiones en orden y acceso permitido o denegado, con los headers de siempre', async () => {
  const s = await servidor();
  const r = await post(s.puerto, RUTA_VISIBLES, enBytes(LOTE));
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo, '{"clase":"ok","visibles":[{"id":"P-0004","rol":"legales_responsable","campos":["estado","responsable","falta","contenido","adjuntos"]},{"id":"P-0005","rol":"legales_otro","campos":["estado","responsable","falta"]}]}');
  assert.equal(cabecera(r, 'content-type'), 'application/json; charset=utf-8');
  assert.equal(cabecera(r, 'content-length'), String(Buffer.byteLength(r.cuerpo)));
  assert.equal(cabecera(r, 'cache-control'), 'no-store');
  const u = personaPorId('carla');
  assert.deepEqual(JSON.parse(r.cuerpo), { clase: 'ok', visibles: decidirVisibles(u, LOTE.fichas) });
  const invertido = await post(s.puerto, RUTA_VISIBLES, enBytes({ ...LOTE, fichas: [...LOTE.fichas].reverse() }));
  assert.deepEqual((JSON.parse(invertido.cuerpo) as { visibles: { id: string }[] }).visibles.map((v) => v.id), ['P-0005', 'P-0004']);
  const casos: readonly (readonly [string, 'adjunto' | 'entrega', FichaEstado, string])[] = [
    ['ana', 'entrega', FICHAS.completado, 'permitido'], ['pablo', 'entrega', FICHAS.completado, 'denegado'], ['carla', 'adjunto', FICHAS.en_plantilla, 'permitido'],
  ];
  for (const [usuario, acceso, ficha, clase] of casos) {
    const a = await post(s.puerto, RUTA_ACCESO, enBytes({ acceso, usuario, ficha }));
    assert.equal(a.status, 200, usuario);
    assert.equal(a.cuerpo, `{"clase":"${clase}"}`, usuario);
    assert.equal(cabecera(a, 'content-type'), 'application/json; charset=utf-8');
    assert.equal(cabecera(a, 'content-length'), String(Buffer.byteLength(a.cuerpo)));
    assert.equal(cabecera(a, 'cache-control'), 'no-store');
  }
  assert.deepEqual(s.avisos, []);
});

test('CA-U12: sin firma, con firma v1, de otro secreto, vencida, de otro cuerpo, de otra ruta, con otro método, con query o barra final, o sin interno, las rutas nuevas dan el 404 sin hecho ni aviso', async () => {
  const s = await servidor();
  const sin = await servidor(false);
  const ref = await referencia404(s.puerto);
  const cuerpo = enBytes(LOTE);
  const otro = enBytes({ ...LOTE, fichas: [FICHAS.en_triage] });
  const T = ahora();
  const h = (firma: string): Record<string, string> => ({ [CABECERA_FIRMA]: firma, 'content-type': 'application/json' });
  const casos: readonly (readonly [string, Pedido404])[] = [
    ['sin firma', { ruta: RUTA_VISIBLES, cuerpo }],
    ['firma vacía', { ruta: RUTA_VISIBLES, cuerpo, headers: h('') }],
    ['firma mal formada', { ruta: RUTA_VISIBLES, cuerpo, headers: h('t=1,f=zz') }],
    ['firma v1 de la misma ruta y método', { ruta: RUTA_VISIBLES, cuerpo, headers: h(await firmarPedido(SECRETO_TEST, 'POST', RUTA_VISIBLES, T)) }],
    ['otro secreto', { ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_VISIBLES, cuerpo, { secreto: 'otro' }) }],
    ['vencida', { ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_VISIBLES, cuerpo, { t: T - 61 }) }],
    ['del futuro', { ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_VISIBLES, cuerpo, { t: T + 61 }) }],
    ['cuerpo alterado después de firmar', { ruta: RUTA_VISIBLES, cuerpo: otro, headers: await firmadoV2(RUTA_VISIBLES, cuerpo) }],
    ['firma válida de otro cuerpo', { ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_VISIBLES, otro) }],
    ['firma de la otra ruta', { ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_ACCESO, cuerpo) }],
    ['acceso con firma de visibles', { ruta: RUTA_ACCESO, cuerpo: enBytes(ACCESO), headers: await firmadoV2(RUTA_VISIBLES, enBytes(ACCESO)) }],
    ['campos sin firma', { ruta: RUTA_CAMPOS, cuerpo: enBytes(CAMPOS) }],
    ['campos con firma de acceso', { ruta: RUTA_CAMPOS, cuerpo: enBytes(CAMPOS), headers: await firmadoV2(RUTA_ACCESO, enBytes(CAMPOS)) }],
    ['GET', { metodo: 'GET', ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_VISIBLES, cuerpo, { metodo: 'GET' }) }],
    ['PUT', { metodo: 'PUT', ruta: RUTA_VISIBLES, cuerpo, headers: await firmadoV2(RUTA_VISIBLES, cuerpo, { metodo: 'PUT' }) }],
    ['DELETE', { metodo: 'DELETE', ruta: RUTA_ACCESO, cuerpo, headers: await firmadoV2(RUTA_ACCESO, cuerpo, { metodo: 'DELETE' }) }],
    ['con query', { ruta: `${RUTA_VISIBLES}?x=1`, cuerpo, headers: await firmadoV2(`${RUTA_VISIBLES}?x=1`, cuerpo) }],
    ['con barra final', { ruta: `${RUTA_VISIBLES}/`, cuerpo, headers: await firmadoV2(`${RUTA_VISIBLES}/`, cuerpo) }],
    ['ruta casi igual', { ruta: '/interno/permisos/visible', cuerpo, headers: await firmadoV2('/interno/permisos/visible', cuerpo) }],
    ['cuerpo inválido sin firma', { ruta: RUTA_VISIBLES, cuerpo: Buffer.from('{no es json') }],
  ];
  for (const [d, p] of casos) {
    igualA404(await pedir(s.puerto, { metodo: 'POST', ...p }), ref, d);
  }
  // permisos sin interno: la firma es válida y aun así el 404
  igualA404(await post(sin.puerto, RUTA_VISIBLES, cuerpo), await referencia404(sin.puerto), 'sin interno');
  igualA404(await post(sin.puerto, RUTA_ACCESO, enBytes(ACCESO)), await referencia404(sin.puerto), 'sin interno, acceso');
  igualA404(await post(sin.puerto, RUTA_CAMPOS, enBytes(CAMPOS)), await referencia404(sin.puerto), 'sin interno, campos');
  assert.deepEqual(await hechos(s), []);
  assert.deepEqual(await hechos(sin), []);
  assert.deepEqual(s.avisos, []);
  assert.deepEqual(sin.avisos, []);
});
type Pedido404 = Parameters<typeof pedir>[1];

test('CA-U13: un cuerpo de TOPE_CONSULTA + 1 bytes da el 404 completo sin hecho; uno de exactamente TOPE_CONSULTA firmado da 200', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  const grande = Buffer.alloc(TOPE_CONSULTA + 1, 0x20);
  igualA404(await post(s.puerto, RUTA_VISIBLES, grande), ref, 'firmado');
  igualA404(await pedir(s.puerto, { metodo: 'POST', ruta: RUTA_VISIBLES, cuerpo: grande }), ref, 'sin firma');
  igualA404(await post(s.puerto, RUTA_ACCESO, grande), ref, 'acceso');
  assert.deepEqual(await hechos(s), []);
  assert.deepEqual(s.avisos, []);
  const justo = Buffer.from(JSON.stringify(LOTE).padEnd(TOPE_CONSULTA, ' '), 'utf8');
  assert.equal(justo.length, TOPE_CONSULTA);
  const r = await post(s.puerto, RUTA_VISIBLES, justo);
  assert.equal(r.status, 200);
  assert.equal((JSON.parse(r.cuerpo) as { visibles: unknown[] }).visibles.length, 2);
  assert.equal((await hechos(s)).length, 1);
});

test('CA-U13: leerCuerpo corta por el tope mientras lee, sigue consumiendo sin guardar y da undefined ante un error del stream', async () => {
  const trozo = Buffer.alloc(600, 0x61);
  const flujo = (...ts: Buffer[]): IncomingMessage => Readable.from(ts) as unknown as IncomingMessage;
  assert.deepEqual(await leerCuerpo(flujo(trozo, trozo), 1200), new Uint8Array(Buffer.concat([trozo, trozo])));
  let leidos = 0;
  const contando = Readable.from((function* () { for (let i = 0; i < 5; i += 1) { leidos += 1; yield trozo; } })()) as unknown as IncomingMessage;
  assert.equal(await leerCuerpo(contando, 1000), undefined);
  assert.equal(leidos, 5, 'siguió leyendo hasta el final');
  assert.deepEqual(await leerCuerpo(flujo(), 10), new Uint8Array(0));
  const roto = new Readable({ read() { this.destroy(new Error('x')); } }) as unknown as IncomingMessage;
  assert.equal(await leerCuerpo(roto, 100), undefined);
});

test('CA-U13: JSON inválido o consulta inválida firmados dan el 404 sin hecho y un solo aviso fijo', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  const f = FICHAS.en_plantilla;
  const trampa = 'trampa-7c2e';
  const casos: readonly (readonly [string, string, Uint8Array])[] = [
    ['JSON inválido', RUTA_VISIBLES, Buffer.from(`{"usuario":"carla",${trampa}`)],
    ['cuerpo vacío', RUTA_VISIBLES, Buffer.alloc(0)],
    ['id repetido', RUTA_VISIBLES, enBytes({ usuario: 'carla', fichas: [f, f] })],
    ['ficha inválida', RUTA_VISIBLES, enBytes({ usuario: 'carla', fichas: [{ ...f, estado: trampa }] })],
    ['usuario numérico', RUTA_VISIBLES, enBytes({ usuario: 4, fichas: [f] })],
    ['acceso desconocido', RUTA_ACCESO, enBytes({ ...ACCESO, acceso: trampa })],
    ['acceso con ficha inválida', RUTA_ACCESO, enBytes({ ...ACCESO, ficha: { ...f, id: 4 } })],
    ['acceso con la forma de visibles', RUTA_ACCESO, enBytes(LOTE)],
    ['visibles con la forma de acceso', RUTA_VISIBLES, enBytes(ACCESO)],
  ];
  let esperados = 0;
  for (const [d, ruta, cuerpo] of casos) {
    igualA404(await post(s.puerto, ruta, cuerpo), ref, d);
    esperados += 1;
    assert.equal(s.avisos.length, esperados, d);
    assert.equal(s.avisos.at(-1), AVISO_FUERA, d);
  }
  assert.deepEqual(await hechos(s), []);
  for (const a of s.avisos) assert.ok(!a.includes(trampa) && !a.includes('P-0') && !a.includes('@'));
});

test('CA-U15: usuario null o desconocido recibe la misma respuesta byte a byte que el admin y deja un listado con usuario null y cantidad 0; en acceso, denegado', async () => {
  const s = await servidor();
  const fichas = Object.values(FICHAS);
  const irene = await post(s.puerto, RUTA_VISIBLES, enBytes({ usuario: 'irene', fichas }));
  const nulo = await post(s.puerto, RUTA_VISIBLES, enBytes({ usuario: null, fichas }));
  const zoe = await post(s.puerto, RUTA_VISIBLES, enBytes({ usuario: 'zoe', fichas }));
  assert.equal(irene.status, 200);
  assert.equal(irene.cuerpo, '{"clase":"ok","visibles":[]}');
  for (const r of [nulo, zoe]) {
    assert.equal(r.status, 200);
    assert.equal(r.cuerpo, irene.cuerpo);
    assert.deepEqual(sinDate(r.crudos), sinDate(irene.crudos));
  }
  const l = await hechos(s);
  assert.deepEqual(l.map((h) => (h as { usuario: string | null }).usuario), ['irene', null, null]);
  assert.ok(l.every((h) => (h as { accion: string; cantidad: number }).accion === 'listado' && (h as { cantidad: number }).cantidad === 0));
  assert.ok(!JSON.stringify(l).includes('zoe'));
  for (const usuario of [null, 'zoe']) {
    const a = await post(s.puerto, RUTA_ACCESO, enBytes({ acceso: 'entrega', usuario, ficha: FICHAS.completado }));
    assert.equal(a.cuerpo, '{"clase":"denegado"}');
  }
  const h = await hechos(s);
  assert.deepEqual(h.slice(3).map((x) => [(x as { accion: string }).accion, (x as { usuario: unknown }).usuario, (x as { pedidoId: string }).pedidoId]),
    [['acceso_denegado', null, 'P-0008'], ['acceso_denegado', null, 'P-0008']]);
  assert.ok(!JSON.stringify(h).includes('zoe'));
});

test('CA-U16: un lote deja un solo listado con la cantidad de decisiones, también vacío; una consulta puntual deja un hecho de acceso con su pedidoId; los dos se leen por /interno/permisos/hechos', async () => {
  const s = await servidor();
  const deLaura = { ...FICHAS.en_redaccion, solicitantes: ['laura.gomez@empresa.test'] };
  const cinco = [FICHAS.recibido, FICHAS.en_plantilla, deLaura, FICHAS.en_triage, FICHAS.listo_para_entrega];   // laura es solicitante de 3
  await post(s.puerto, RUTA_VISIBLES, enBytes({ usuario: 'laura', fichas: cinco }));
  await post(s.puerto, RUTA_VISIBLES, enBytes({ usuario: 'laura', fichas: [] }));
  await post(s.puerto, RUTA_ACCESO, enBytes(ACCESO));
  await post(s.puerto, RUTA_ACCESO, enBytes({ acceso: 'entrega', usuario: 'pablo', ficha: FICHAS.completado }));
  const ruta = RUTA_HECHOS;
  const r = await pedir(s.puerto, { ruta, headers: { [CABECERA_FIRMA]: await firmarPedido(SECRETO_TEST, 'GET', ruta, ahora()) } });
  assert.equal(r.status, 200);
  const l = JSON.parse(r.cuerpo) as { hechos: Record<string, unknown>[]; cursor: string };
  assert.equal(l.hechos.length, 4);
  assert.deepEqual(l.hechos.map((h) => h.id), ['permisos:1', 'permisos:2', 'permisos:3', 'permisos:4']);
  assert.deepEqual(l.hechos[0], { id: 'permisos:1', origen: 'permisos', en: l.hechos[0]?.en, usuario: 'laura', accion: 'listado', cantidad: 3 });
  assert.equal(l.hechos[1]?.cantidad, 0);
  assert.deepEqual(l.hechos[2], { id: 'permisos:3', origen: 'permisos', en: l.hechos[2]?.en, pedidoId: 'P-0004', usuario: 'carla', accion: 'acceso_permitido' });
  assert.equal(l.hechos[3]?.accion, 'acceso_denegado');
  assert.equal(l.hechos[3]?.pedidoId, 'P-0008');
  assert.equal(l.cursor, 'permisos:4');
});

test('las rutas públicas de antes (/pedidos/*) ya no existen en permisos: el 404 sin hecho; GET /interno/permisos/hechos con firma v2 también da el 404', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  igualA404(await pedir(s.puerto, { ruta: '/pedidos/P-0003/estado', headers: { 'x-user': 'ana' } }), ref, 'estado');
  igualA404(await pedir(s.puerto, { ruta: '/pedidos/P-0004', headers: { 'x-user': 'carla' } }), ref, 'pedido');
  assert.deepEqual(await hechos(s), []);
  const v2 = await firmarConCuerpo(SECRETO_TEST, 'GET', RUTA_HECHOS, new Uint8Array(0), ahora());
  igualA404(await pedir(s.puerto, { ruta: RUTA_HECHOS, headers: { [CABECERA_FIRMA]: v2 } }), ref, 'v2 en hechos');
  const v1 = await pedir(s.puerto, { ruta: RUTA_HECHOS, headers: { [CABECERA_FIRMA]: await firmarPedido(SECRETO_TEST, 'GET', RUTA_HECHOS, ahora()) } });
  assert.equal(v1.status, 200);
});

test('campos: con firma v2 válida responde los campos que ve el usuario y deja un hecho de acceso con el pedidoId', async () => {
  const s = await servidor();
  const tabla: readonly (readonly [unknown, string, string | null, string])[] = [
    [CAMPOS, '{"clase":"ok","campos":["estado","responsable","falta"]}', 'laura', 'acceso_permitido'],
    [{ ...CAMPOS, usuario: 'carla' }, '{"clase":"ok","campos":["estado","responsable","falta","contenido","adjuntos"]}', 'carla', 'acceso_permitido'],
    [{ ...CAMPOS, usuario: 'beto' }, '{"clase":"ok","campos":[]}', 'beto', 'acceso_denegado'],
    [{ ...CAMPOS, usuario: 'zoe' }, '{"clase":"ok","campos":[]}', null, 'acceso_denegado'],
    [{ ...CAMPOS, usuario: null }, '{"clase":"ok","campos":[]}', null, 'acceso_denegado'],
    [{ usuario: 'carla', pedidoId: 'P-9999', ficha: null }, '{"clase":"ok","campos":[]}', 'carla', 'acceso_denegado'],
  ];
  for (const [consulta, cuerpo] of tabla) {
    const r = await post(s.puerto, RUTA_CAMPOS, enBytes(consulta));
    assert.equal(r.status, 200, JSON.stringify(consulta));
    assert.equal(r.cuerpo, cuerpo, JSON.stringify(consulta));
  }
  const hs = await hechos(s) as { pedidoId: string; usuario: string | null; accion: string }[];
  assert.deepEqual(hs.map((h) => [h.pedidoId, h.usuario, h.accion]), tabla.map(([c, , u, a]) => [(c as { pedidoId: string }).pedidoId, u, a]));
  for (const h of hs) assert.deepEqual(Object.keys(h).sort(), ['accion', 'en', 'id', 'origen', 'pedidoId', 'usuario']);
  assert.deepEqual(s.avisos, []);
});

test('campos: una ficha de otro pedido, un ID mal formado o una clave de más dan el 404 sin hecho y un aviso fijo', async () => {
  const s = await servidor();
  const ref = await referencia404(s.puerto);
  for (const mala of [{ ...CAMPOS, pedidoId: 'P-0099' }, { ...CAMPOS, pedidoId: 'P-1' }, { ...CAMPOS, extra: 1 }, { usuario: 'carla', pedidoId: 'P-0004' }]) {
    igualA404(await post(s.puerto, RUTA_CAMPOS, enBytes(mala)), ref, JSON.stringify(mala));
  }
  assert.deepEqual(await hechos(s), []);
  assert.deepEqual(s.avisos, Array(4).fill(AVISO_FUERA));
});
