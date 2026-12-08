import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  ACCESOS, AVISO_DECISOR, CABECERA_FIRMA, FICHAS, RESULTADOS_ACCESO, RUTA_ACCESO, RUTA_CAMPOS, RUTA_VISIBLES, TOPE_CONSULTA, consultaAcceso, consultaCampos, consultaVisibles,
  decisorHttp, firmarConCuerpo, firmarPedido, lecturaHechosPermisos, llamarInterno, respuestaAcceso, respuestaCampos, respuestaVisibles, verificarFirma,
  verificarFirmaConCuerpo,
} from '../../src/contrato/index.ts';
import type {
  Acceso, ConsultaAcceso, ConsultaVisibles, DecisionVisible, DecisorPermisos, FichaEstado, RespuestaAcceso, RespuestaVisibles, ResultadoAcceso,
  VerificacionFirma,
} from '../../src/contrato/index.ts';

const SECRETO = 'secreto-e2e-4b9d';
const T0 = 1765100000;
const RUTA_V = '/interno/permisos/visibles';
const RUTA_A = '/interno/permisos/acceso';
const enBytes = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const CUERPO0 = enBytes({ usuario: 'carla', fichas: [{ id: 'P-0004' }] });
const referencia = (secreto: string, ruta: string, t: number, cuerpo: Uint8Array, metodo = 'POST'): string =>
  `t=${t},f=${createHmac('sha256', secreto).update(`v2\n${metodo}\n${ruta}\n${t}\n${createHash('sha256').update(cuerpo).digest('hex')}`).digest('hex')}`;

const EN = '2026-12-01T09:00:00.000Z';
const LISTADO = { id: 'permisos:1', origen: 'permisos', en: EN, usuario: 'carla', accion: 'listado', cantidad: 3 };
const ACCESO = { id: 'permisos:2', origen: 'permisos', en: EN, pedidoId: 'P-0004', usuario: null, accion: 'acceso_denegado' };
const lectura = (...hechos: readonly unknown[]): unknown => ({ clase: 'ok', hechos, cursor: 'permisos:2' });

test('CA-U10: lecturaHechosPermisos acepta listado con seis claves exactas y rechaza listado con pedidoId, sin cantidad o con cantidad inválida, y acceso con cantidad', () => {
  const ok = lectura(LISTADO, ACCESO, { ...LISTADO, id: 'permisos:3', usuario: null, cantidad: 0 });
  assert.deepEqual(lecturaHechosPermisos(ok), ok);
  const rechazados: readonly (readonly [string, unknown])[] = [
    ['listado con pedidoId', { ...LISTADO, pedidoId: 'P-0004' }],
    ['listado sin cantidad y con pedidoId', { id: LISTADO.id, origen: 'permisos', en: EN, usuario: 'carla', accion: 'listado', pedidoId: 'P-0004' }],
    ['listado sin cantidad', { id: LISTADO.id, origen: 'permisos', en: EN, usuario: 'carla', accion: 'listado' }],
    ['cantidad negativa', { ...LISTADO, cantidad: -1 }],
    ['cantidad decimal', { ...LISTADO, cantidad: 1.5 }],
    ['cantidad de texto', { ...LISTADO, cantidad: '3' }],
    ['cantidad no segura', { ...LISTADO, cantidad: Number.MAX_SAFE_INTEGER + 1 }],
    ['séptima clave', { ...LISTADO, cuerpo: 'TRAMPA' }],
    ['acceso con cantidad', { ...ACCESO, cantidad: 1 }],
    ['acceso con cantidad en lugar de pedidoId', { id: ACCESO.id, origen: 'permisos', en: EN, usuario: null, accion: 'acceso_denegado', cantidad: 1 }],
    ['acceso sin pedidoId', { id: ACCESO.id, origen: 'permisos', en: EN, usuario: null, accion: 'acceso_denegado', extra: 1 }],
    ['listado con usuario numérico', { ...LISTADO, usuario: 4 }],
  ];
  for (const [d, h] of rechazados) assert.equal(lecturaHechosPermisos(lectura(LISTADO, h)), undefined, d);
});

test('CA-U7: firmarConCuerpo da t=<t>,f=<hex> igual a createHmac sobre v2, método, ruta, t y el SHA-256 del cuerpo, y rechaza con secreto vacío', async () => {
  assert.equal(await firmarConCuerpo(SECRETO, 'POST', RUTA_V, CUERPO0, T0), referencia(SECRETO, RUTA_V, T0, CUERPO0));
  assert.equal(await firmarConCuerpo(SECRETO, 'POST', RUTA_A, new Uint8Array(0), T0), referencia(SECRETO, RUTA_A, T0, new Uint8Array(0)));
  const ahora = Math.floor(Date.now() / 1000);
  const f = await firmarConCuerpo(SECRETO, 'POST', RUTA_V, CUERPO0);
  assert.ok([ahora - 1, ahora, ahora + 1].some((t) => f === referencia(SECRETO, RUTA_V, t, CUERPO0)));
  await assert.rejects(firmarConCuerpo('', 'POST', RUTA_V, CUERPO0, T0));
});

test('CA-U7: verificarFirmaConCuerpo acepta solo el mismo método, ruta, cuerpo y secreto dentro de ±60 s y da invalida sin rechazar en cualquier otro caso', async () => {
  const F = referencia(SECRETO, RUTA_V, T0, CUERPO0);
  const f = F.split('f=')[1] ?? '';
  const alterado = Uint8Array.from(CUERPO0);
  alterado[3] = (alterado[3] ?? 0) ^ 1;
  const otroPedido = enBytes({ usuario: 'carla', fichas: [{ id: 'P-0005' }] });
  const v1 = await firmarPedido(SECRETO, 'POST', RUTA_V, T0);
  const tabla: readonly (readonly [string, unknown, string, string, Uint8Array, number, string, VerificacionFirma])[] = [
    ['válida en t', F, 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'valida'],
    ['válida en t + 60', F, 'POST', RUTA_V, CUERPO0, T0 + 60, SECRETO, 'valida'],
    ['válida en t - 60', F, 'POST', RUTA_V, CUERPO0, T0 - 60, SECRETO, 'valida'],
    ['cuerpo alterado en un byte', F, 'POST', RUTA_V, alterado, T0, SECRETO, 'invalida'],
    ['cuerpo de otra consulta', F, 'POST', RUTA_V, otroPedido, T0, SECRETO, 'invalida'],
    ['cuerpo vacío', F, 'POST', RUTA_V, new Uint8Array(0), T0, SECRETO, 'invalida'],
    ['método GET', F, 'GET', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['método PUT', F, 'PUT', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['la otra ruta', F, 'POST', RUTA_A, CUERPO0, T0, SECRETO, 'invalida'],
    ['ruta con query', F, 'POST', `${RUTA_V}?x=1`, CUERPO0, T0, SECRETO, 'invalida'],
    ['ruta con barra final', F, 'POST', `${RUTA_V}/`, CUERPO0, T0, SECRETO, 'invalida'],
    ['ahora = t + 61', F, 'POST', RUTA_V, CUERPO0, T0 + 61, SECRETO, 'invalida'],
    ['ahora = t - 61', F, 'POST', RUTA_V, CUERPO0, T0 - 61, SECRETO, 'invalida'],
    ['otro secreto', F, 'POST', RUTA_V, CUERPO0, T0, 'otro-secreto', 'invalida'],
    ['secreto vacío', F, 'POST', RUTA_V, CUERPO0, T0, '', 'invalida'],
    ['undefined', undefined, 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['lista', [F], 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['vacío', '', 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['espacio después', `${F} `, 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['f en mayúsculas', `t=${T0},f=${f.toUpperCase()}`, 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['f de 63', `t=${T0},f=${f.slice(0, -1)}`, 'POST', RUTA_V, CUERPO0, T0, SECRETO, 'invalida'],
    ['t cambiado con el mismo f', `t=${T0 + 1},f=${f}`, 'POST', RUTA_V, CUERPO0, T0 + 1, SECRETO, 'invalida'],
    ['firma v1 de la misma ruta y método', v1, 'POST', RUTA_V, CUERPO0, Number(v1.split(',')[0]?.slice(2)), SECRETO, 'invalida'],
  ];
  for (const [d, valor, metodo, ruta, cuerpo, ahora, secreto, esperado] of tabla) {
    assert.equal(await verificarFirmaConCuerpo(valor, secreto, metodo, ruta, cuerpo, ahora), esperado, d);
  }
});

test('CA-U7: una firma v1 no vale como v2 ni una v2 como v1, y verificarFirmaConCuerpo usa crypto.subtle.verify', async () => {
  const v1 = await firmarPedido(SECRETO, 'POST', RUTA_V, T0);
  const v2 = await firmarConCuerpo(SECRETO, 'POST', RUTA_V, CUERPO0, T0);
  assert.equal(await verificarFirma(v1, SECRETO, 'POST', RUTA_V, T0), 'valida');
  assert.equal(await verificarFirma(v2, SECRETO, 'POST', RUTA_V, T0), 'invalida');
  assert.equal(await verificarFirmaConCuerpo(v2, SECRETO, 'POST', RUTA_V, CUERPO0, T0), 'valida');
  assert.equal(await verificarFirmaConCuerpo(v1, SECRETO, 'POST', RUTA_V, CUERPO0, T0), 'invalida');
  const fuente = readFileSync(new URL('../../../contrato/src/servicios.ts', import.meta.url), 'utf8');
  const i = fuente.indexOf('export async function verificarFirmaConCuerpo');
  assert.notEqual(i, -1);
  const cuerpo = fuente.slice(i, fuente.indexOf('\n}\n', i));
  assert.ok(cuerpo.includes('crypto.subtle.verify('));
  for (const prohibido of ['crypto.subtle.sign(', 'hex(', '.includes(', 'timingSafeEqual']) assert.ok(!cuerpo.includes(prohibido), prohibido);
});

type Manejador = (req: IncomingMessage, res: ServerResponse, cuerpo: Buffer) => void;
interface Recibida {
  readonly metodo: string; readonly url: string; readonly tipo: string | undefined; readonly cuerpo: Buffer;
  readonly verificacion: VerificacionFirma; readonly crudos: readonly string[];
}
async function conServidor(m: Manejador, f: (url: string, recibidas: Recibida[]) => Promise<void>): Promise<void> {
  const recibidas: Recibida[] = [];
  const s: Server = createServer((req, res) => {
    const trozos: Buffer[] = [];
    req.on('data', (c: Buffer) => trozos.push(c));
    req.on('end', () => {
      const cuerpo = Buffer.concat(trozos);
      const firma = req.headers[CABECERA_FIRMA];
      void verificarFirmaConCuerpo(firma, SECRETO, req.method ?? '', req.url ?? '', cuerpo).then((verificacion) => {
        recibidas.push({ metodo: req.method ?? '', url: req.url ?? '', tipo: req.headers['content-type'], cuerpo, verificacion, crudos: req.rawHeaders });
        m(req, res, cuerpo);
      });
    });
  });
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  try { await f(url, recibidas); } finally { await new Promise<void>((r) => { s.close(() => { r(); }); s.closeAllConnections(); }); }
}
const responder = (status: number, cuerpo: string): Manejador => (_q, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(cuerpo); };

test('CA-U8: llamarInterno con cuerpo hace POST JSON firmado v2 sobre los bytes que recibe un node:http real, también con ñ y é, y clasifica las fallas como el GET', async () => {
  const consulta = { usuario: 'carla', nota: 'ñandú café él', fichas: [{ id: 'P-0004' }] };
  await conServidor(responder(200, '{"clase":"ok"}'), async (url, recibidas) => {
    assert.deepEqual(await llamarInterno({ url, secreto: SECRETO }, RUTA_V, consulta), { clase: 'ok', cuerpo: { clase: 'ok' } });
    assert.equal(recibidas.length, 1);
    const r = recibidas[0];
    assert.equal(r?.metodo, 'POST');
    assert.equal(r?.url, RUTA_V);
    assert.equal(r?.tipo, 'application/json');
    assert.equal(r?.verificacion, 'valida');
    assert.deepEqual(r?.cuerpo, Buffer.from(JSON.stringify(consulta), 'utf8'));
    assert.ok(r?.cuerpo.includes(Buffer.from('ñ', 'utf8')));
    const visto = `${r?.crudos.join('\n')}\n${r?.url}`.toLowerCase();
    assert.ok(!visto.includes(SECRETO));
    assert.equal(r?.crudos.filter((h) => h.toLowerCase() === CABECERA_FIRMA).length, 1);
  });
  // una consulta puntual con cuerpo falsy sigue siendo con cuerpo
  await conServidor(responder(200, '{}'), async (url, recibidas) => {
    assert.deepEqual(await llamarInterno({ url, secreto: SECRETO }, RUTA_A, null), { clase: 'ok', cuerpo: {} });
    assert.equal(recibidas[0]?.metodo, 'POST');
    assert.equal(recibidas[0]?.cuerpo.toString('utf8'), 'null');
    assert.equal(recibidas[0]?.verificacion, 'valida');
  });
  const cerrado = await new Promise<string>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; s.close(() => { res(u); }); });
  });
  assert.deepEqual(await llamarInterno({ url: cerrado, secreto: SECRETO }, RUTA_V, consulta), { clase: 'falla', falla: 'sin_respuesta' });
  const lentos: readonly (readonly [string, Manejador])[] = [
    ['silencio', () => { /* nunca contesta */ }],
    ['cuerpo colgado', (_q, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); }],
  ];
  for (const [d, m] of lentos) {
    await conServidor(m, async (url) => {
      assert.deepEqual(await llamarInterno({ url, secreto: SECRETO, tiempoMs: 200 }, RUTA_V, consulta), { clase: 'falla', falla: 'tiempo_agotado' }, d);
    });
  }
  for (const status of [404, 500]) {
    await conServidor(responder(status, '{}'), async (url) => {
      assert.deepEqual(await llamarInterno({ url, secreto: SECRETO }, RUTA_V, consulta), { clase: 'falla', falla: 'rechazado' }, String(status));
    });
  }
  await conServidor(responder(200, 'no es json'), async (url) => {
    assert.deepEqual(await llamarInterno({ url, secreto: SECRETO }, RUTA_V, consulta), { clase: 'falla', falla: 'fuera_de_contrato' });
  });
  await conServidor(responder(200, '{}'), async (url, recibidas) => {
    assert.deepEqual(await llamarInterno({ url, secreto: '' }, RUTA_V, consulta), { clase: 'falla', falla: 'rechazado' });
    assert.deepEqual(recibidas, []);
  });
  await conServidor(responder(200, '{}'), async (destino, enDestino) => {
    await conServidor((_q, res) => { res.writeHead(307, { location: `${destino}/robado` }); res.end(); }, async (origen, enOrigen) => {
      assert.deepEqual(await llamarInterno({ url: origen, secreto: SECRETO }, RUTA_V, consulta), { clase: 'falla', falla: 'sin_respuesta' });
      assert.equal(enOrigen.length, 1);
      assert.deepEqual(enDestino, []);
    });
  });
});

test('CA-U4: el contrato exporta las rutas internas nuevas, el tope, el aviso del decisor, ACCESOS y RESULTADOS_ACCESO', () => {
  assert.equal(RUTA_VISIBLES, '/interno/permisos/visibles');
  assert.equal(RUTA_ACCESO, '/interno/permisos/acceso');
  assert.equal(RUTA_CAMPOS, '/interno/permisos/campos');
  assert.equal(TOPE_CONSULTA, 1048576);
  assert.equal(AVISO_DECISOR, 'app: permisos no decidió, se niega');
  assert.deepEqual(ACCESOS, ['adjunto', 'entrega']);
  assert.deepEqual(RESULTADOS_ACCESO, ['permitido', 'denegado']);
});

test('CA-U4: consultas, respuestas y DecisorPermisos son uniones de tipos sin boolean (typecheck)', async () => {
  const f: FichaEstado = FICHAS.en_plantilla;
  const cv: ConsultaVisibles = { usuario: null, fichas: [f] };
  const ca: ConsultaAcceso = { acceso: 'entrega', usuario: 'ana', ficha: f };
  const rv: RespuestaVisibles = { clase: 'ok', visibles: [{ id: 'P-0004', rol: 'solicitante', campos: ['estado'] } satisfies DecisionVisible] };
  const ra: RespuestaAcceso = { clase: 'permitido' };
  const a: Acceso = 'adjunto';
  const r: ResultadoAcceso = 'denegado';
  // @ts-expect-error 'otro' no es un Acceso
  const mala: Acceso = 'otro';
  // @ts-expect-error 'quizas' no es una clase de RespuestaAcceso
  const mala2: RespuestaAcceso = { clase: 'quizas' };
  const decisor: DecisorPermisos = { visibles: async () => [], acceso: async () => 'denegado', campos: async () => [] };
  assert.deepEqual([cv.fichas.length, ca.acceso, rv.clase, ra.clase, a, r, mala, mala2.clase], [1, 'entrega', 'ok', 'permitido', 'adjunto', 'denegado', 'otro', 'quizas']);
  assert.deepEqual(await decisor.visibles(null, []), []);
  const fuente = [readFileSync(new URL('../../../contrato/src/servicios.ts', import.meta.url), 'utf8'), readFileSync(new URL('../../src/contrato/cliente-permisos.ts', import.meta.url), 'utf8')].join('\n');
  assert.ok(!/\bboolean\b|\bany\b/.test(fuente));
});

const CONSULTA_V = { usuario: 'carla', fichas: [FICHAS.en_plantilla, FICHAS.en_redaccion] };
const CONSULTA_A = { acceso: 'adjunto', usuario: 'carla', ficha: FICHAS.en_plantilla };

test('CA-U5: consultaVisibles y consultaAcceso copian la consulta válida sin claves extra y dan undefined ante cualquier pieza inválida o un id repetido', () => {
  const trampa = 'contenido-trampa-7c2e';
  const conExtra = {
    usuario: 'carla', extra: trampa,
    fichas: [{ ...FICHAS.en_plantilla, contenido: trampa }, { ...FICHAS.en_redaccion, adjuntos: [trampa] }],
  };
  const v = consultaVisibles(conExtra);
  assert.deepEqual(v, CONSULTA_V);
  assert.ok(!JSON.stringify(v).includes(trampa));
  assert.notEqual(v?.fichas[0], FICHAS.en_plantilla);
  assert.deepEqual(consultaVisibles({ usuario: null, fichas: [] }), { usuario: null, fichas: [] });
  const a = consultaAcceso({ ...CONSULTA_A, extra: trampa, ficha: { ...FICHAS.en_plantilla, contenido: trampa } });
  assert.deepEqual(a, CONSULTA_A);
  assert.ok(!JSON.stringify(a).includes(trampa));
  assert.deepEqual(consultaAcceso({ ...CONSULTA_A, acceso: 'entrega', usuario: null }), { ...CONSULTA_A, acceso: 'entrega', usuario: null });

  const f = FICHAS.en_plantilla;
  const lote = (c: Record<string, unknown>): unknown => ({ ...CONSULTA_V, ...c });
  const malasV: readonly (readonly [string, unknown])[] = [
    ['no es objeto', 'texto'], ['null', null], ['lista', []], ['sin usuario', { fichas: [] }], ['usuario numérico', lote({ usuario: 4 })],
    ['usuario undefined', lote({ usuario: undefined })], ['sin fichas', { usuario: null }], ['fichas no es lista', lote({ fichas: {} })],
    ['ficha no es objeto', lote({ fichas: [3] })], ['ficha sin id', lote({ fichas: [{ ...f, id: undefined }] })], ['id numérico', lote({ fichas: [{ ...f, id: 4 }] })],
    ['estado desconocido', lote({ fichas: [{ ...f, estado: 'inventado' }] })], ['responsable numérico', lote({ fichas: [{ ...f, responsable: 4 }] })],
    ['falta con campo desconocido', lote({ fichas: [{ ...f, falta: ['zzz'] }] })], ['solicitantes con número', lote({ fichas: [{ ...f, solicitantes: [4] }] })],
    ['id repetido', lote({ fichas: [f, { ...FICHAS.en_redaccion, id: f.id }] })], ['la misma ficha dos veces', lote({ fichas: [f, f] })],
    ['id vacío', lote({ fichas: [{ ...f, id: '' }] })], ['id fuera de formato', lote({ fichas: [{ ...f, id: 'pedido-4' }] })],
    ['id con tres dígitos', lote({ fichas: [{ ...f, id: 'P-004' }] })], ['id en minúsculas', lote({ fichas: [{ ...f, id: 'p-0004' }] })],
  ];
  for (const [d, e] of malasV) assert.equal(consultaVisibles(e), undefined, d);
  const puntual = (c: Record<string, unknown>): unknown => ({ ...CONSULTA_A, ...c });
  const malasA: readonly (readonly [string, unknown])[] = [
    ['no es objeto', 3], ['sin acceso', { usuario: null, ficha: f }], ['acceso desconocido', puntual({ acceso: 'borrar' })], ['acceso numérico', puntual({ acceso: 1 })],
    ['usuario numérico', puntual({ usuario: 4 })], ['sin usuario', { acceso: 'adjunto', ficha: f }], ['sin ficha', { acceso: 'adjunto', usuario: null }],
    ['ficha inválida', puntual({ ficha: { ...f, estado: 'x' } })], ['ficha sin id', puntual({ ficha: { ...f, id: undefined } })], ['ficha es lista', puntual({ ficha: [f] })],
    ['ficha con id vacío', puntual({ ficha: { ...f, id: '' } })], ['ficha con id fuera de formato', puntual({ ficha: { ...f, id: 'P-1' } })],
  ];
  for (const [d, e] of malasA) assert.equal(consultaAcceso(e), undefined, d);
});

test('CA-U6: respuestaVisibles exige claves exactas, ids pedidos sin repetir, rol y campos válidos y no vacíos', () => {
  const pedidas = [FICHAS.en_plantilla, FICHAS.en_redaccion];
  const D4 = { id: 'P-0004', rol: 'legales_responsable', campos: ['estado', 'responsable'] };
  const D5 = { id: 'P-0005', rol: 'legales_otro', campos: ['estado'] };
  const ok = respuestaVisibles({ clase: 'ok', visibles: [D4, D5] }, pedidas);
  assert.deepEqual(ok, { clase: 'ok', visibles: [D4, D5] });
  assert.deepEqual(respuestaVisibles({ clase: 'ok', visibles: [] }, pedidas), { clase: 'ok', visibles: [] });
  assert.deepEqual(respuestaVisibles({ clase: 'ok', visibles: [D5] }, pedidas), { clase: 'ok', visibles: [D5] });
  const copiada = respuestaVisibles({ clase: 'ok', visibles: [D4] }, pedidas);
  assert.notEqual(copiada?.visibles[0], D4);
  const con = (...v: unknown[]): unknown => ({ clase: 'ok', visibles: v });
  const malas: readonly (readonly [string, unknown])[] = [
    ['no es objeto', null], ['texto', 'ok'], ['clase otra', { clase: 'no', visibles: [] }], ['sin visibles', { clase: 'ok' }], ['visibles no es lista', { clase: 'ok', visibles: {} }],
    ['clave de más', { clase: 'ok', visibles: [], extra: 1 }], ['elemento no es objeto', con(3)], ['elemento con clave de más', con({ ...D4, ficha: FICHAS.en_plantilla })],
    ['elemento sin campos', con({ id: 'P-0004', rol: 'legales_otro' })], ['id no pedido', con({ ...D4, id: 'P-0099' })], ['id numérico', con({ ...D4, id: 4 })],
    ['id repetido', con(D4, { ...D5, id: 'P-0004' })], ['mismo elemento dos veces', con(D4, D4)], ['rol otro_empleado', con({ ...D4, rol: 'otro_empleado' })],
    ['rol desconocido', con({ ...D4, rol: 'admin' })], ['campos vacío', con({ ...D4, campos: [] })], ['campos no es lista', con({ ...D4, campos: 'estado' })],
    ['campo desconocido', con({ ...D4, campos: ['estado', 'secreto'] })], ['campo repetido', con({ ...D4, campos: ['estado', 'estado'] })], ['campo numérico', con({ ...D4, campos: [1] })],
  ];
  for (const [d, e] of malas) assert.equal(respuestaVisibles(e, pedidas), undefined, d);
});

test('CA-U6: respuestaAcceso acepta solo permitido o denegado, sin claves de más', () => {
  assert.deepEqual(respuestaAcceso({ clase: 'permitido' }), { clase: 'permitido' });
  assert.deepEqual(respuestaAcceso({ clase: 'denegado' }), { clase: 'denegado' });
  const malas: readonly unknown[] = [
    null, 'permitido', [], {}, { clase: 'ok' }, { clase: 'PERMITIDO' }, { clase: 1 }, { clase: 'permitido', extra: 1 }, { clase: 'permitido', visibles: [] },
    { clase: ['permitido'] }, { clase: true },
  ];
  for (const m of malas) assert.equal(respuestaAcceso(m), undefined, JSON.stringify(m));
});

test('CA-U9: decisorHttp pregunta por POST y devuelve lo validado; ante cada falla y cada respuesta fuera de contrato niega con AVISO_DECISOR sin URL, secreto ni IDs', async () => {
  const fichas = [FICHAS.en_plantilla, FICHAS.en_redaccion];
  const D4 = { id: 'P-0004', rol: 'legales_responsable', campos: ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'] };
  await conServidor(
    (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.url === RUTA_VISIBLES ? JSON.stringify({ clase: 'ok', visibles: [D4] }) : '{"clase":"permitido"}'); },
    async (url, recibidas) => {
      const avisos: string[] = [];
      const d = decisorHttp({ url, secreto: SECRETO }, (l) => avisos.push(l));
      assert.deepEqual(await d.visibles('carla', fichas), [D4]);
      assert.equal(await d.acceso('adjunto', 'carla', { ...FICHAS.en_plantilla, contenido: 'trampa' } as FichaEstado), 'permitido');
      assert.deepEqual(avisos, []);
      assert.deepEqual(recibidas.map((r) => [r.metodo, r.url, r.verificacion]), [['POST', RUTA_VISIBLES, 'valida'], ['POST', RUTA_ACCESO, 'valida']]);
      assert.deepEqual(JSON.parse(recibidas[0]?.cuerpo.toString('utf8') ?? ''), { usuario: 'carla', fichas });
      assert.deepEqual(JSON.parse(recibidas[1]?.cuerpo.toString('utf8') ?? ''), { acceso: 'adjunto', usuario: 'carla', ficha: FICHAS.en_plantilla });
    },
  );
  const cerrado = await new Promise<string>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; s.close(() => { res(u); }); });
  });
  const modos: readonly (readonly [string, string | undefined, Manejador | undefined])[] = [
    ['puerto cerrado', cerrado, undefined],
    ['silencio', undefined, () => { /* nunca contesta */ }],
    ['404', undefined, responder(404, '{}')],
    ['500', undefined, responder(500, '{}')],
    ['no es JSON', undefined, responder(200, 'no es json')],
    ['respuesta de la otra consulta', undefined, responder(200, '{"clase":"ok","visibles":[]}')],
    ['clase ok con clave de más', undefined, responder(200, '{"clase":"ok","visibles":[],"x":1}')],
    ['id no pedido', undefined, responder(200, JSON.stringify({ clase: 'ok', visibles: [{ ...D4, id: 'P-0099' }] }))],
    ['permitido con clave de más', undefined, responder(200, '{"clase":"permitido","x":1}')],
    ['clase desconocida', undefined, responder(200, '{"clase":"quizas"}')],
  ];
  for (const [nombre, urlFija, m] of modos) {
    const probar = async (url: string): Promise<void> => {
      const avisos: string[] = [];
      const d = decisorHttp({ url, secreto: SECRETO, tiempoMs: 200 }, (l) => avisos.push(l));
      const v = await d.visibles('carla', fichas);
      const a = await d.acceso('entrega', 'ana', FICHAS.completado);
      // la respuesta del modo "otra consulta" es válida para visibles; lo que importa es que acceso niegue
      if (nombre !== 'respuesta de la otra consulta') assert.deepEqual(v, [], nombre);
      assert.equal(a, 'denegado', nombre);
      // una línea por consulta negada: dos, salvo si la respuesta de visibles es válida (solo niega acceso)
      assert.deepEqual(avisos, nombre === 'respuesta de la otra consulta' ? [AVISO_DECISOR] : [AVISO_DECISOR, AVISO_DECISOR], nombre);
      for (const l of avisos) for (const prohibido of [url, SECRETO, 't=', 'P-0', '@']) assert.ok(!l.includes(prohibido), `${nombre}: ${prohibido}`);
    };
    if (urlFija !== undefined) await probar(urlFija);
    else await conServidor(m ?? (() => undefined), async (url) => { await probar(url); });
  }
  const sin: DecisorPermisos = decisorHttp({ url: cerrado, secreto: SECRETO });
  assert.deepEqual(await sin.visibles(null, []), []);
  assert.equal(await sin.acceso('adjunto', null, FICHAS.recibido), 'denegado');
  assert.equal(await decisorHttp({ url: cerrado, secreto: '' }).acceso('adjunto', 'carla', FICHAS.recibido), 'denegado');
});

test('consultaCampos copia usuario, pedidoId y ficha (o null) sin claves extra, y da undefined ante cualquier pieza inválida o una ficha de otro pedido', () => {
  const f = FICHAS.en_plantilla;
  assert.deepEqual(consultaCampos({ usuario: 'carla', pedidoId: f.id, ficha: { ...f, contenido: 'trampa' } }), { usuario: 'carla', pedidoId: f.id, ficha: f });
  assert.deepEqual(consultaCampos({ usuario: null, pedidoId: 'P-9999', ficha: null }), { usuario: null, pedidoId: 'P-9999', ficha: null });
  const malas: readonly unknown[] = [
    null, [], 'x', {}, { usuario: 'carla', pedidoId: f.id }, { usuario: 'carla', pedidoId: f.id, ficha: null, extra: 1 },
    { usuario: 3, pedidoId: f.id, ficha: null }, { usuario: 'carla', pedidoId: 'P-1', ficha: null }, { usuario: 'carla', pedidoId: 'p-0004', ficha: null },
    { usuario: 'carla', pedidoId: 'P-0099', ficha: f }, { usuario: 'carla', pedidoId: f.id, ficha: { ...f, estado: 'inventado' } },
    { usuario: 'carla', pedidoId: f.id, ficha: 3 },
  ];
  for (const m of malas) assert.equal(consultaCampos(m), undefined, JSON.stringify(m));
});

test('respuestaCampos acepta campos válidos sin repetir, también vacíos, y nada más', () => {
  assert.deepEqual(respuestaCampos({ clase: 'ok', campos: ['estado', 'falta'] }), { clase: 'ok', campos: ['estado', 'falta'] });
  assert.deepEqual(respuestaCampos({ clase: 'ok', campos: [] }), { clase: 'ok', campos: [] });
  const malas: readonly unknown[] = [
    null, {}, { clase: 'ok' }, { clase: 'permitido' }, { clase: 'ok', campos: ['estado'], x: 1 }, { clase: 'ok', campos: ['inventado'] },
    { clase: 'ok', campos: ['estado', 'estado'] }, { clase: 'ok', campos: 'estado' },
  ];
  for (const m of malas) assert.equal(respuestaCampos(m), undefined, JSON.stringify(m));
});

test('decisorHttp.campos pregunta por POST firmado con la ficha clave por clave (o null) y niega con [] y AVISO_DECISOR ante falla o respuesta fuera de contrato', async () => {
  await conServidor(
    (_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"clase":"ok","campos":["estado","responsable","falta"]}'); },
    async (url, recibidas) => {
      const avisos: string[] = [];
      const d = decisorHttp({ url, secreto: SECRETO }, (l) => avisos.push(l));
      assert.deepEqual(await d.campos('laura', 'P-0004', { ...FICHAS.en_plantilla, contenido: 'trampa' } as FichaEstado), ['estado', 'responsable', 'falta']);
      assert.deepEqual(await d.campos(null, 'P-9999', undefined), ['estado', 'responsable', 'falta']);
      assert.deepEqual(avisos, []);
      assert.deepEqual(recibidas.map((r) => [r.metodo, r.url, r.verificacion]), [['POST', RUTA_CAMPOS, 'valida'], ['POST', RUTA_CAMPOS, 'valida']]);
      assert.deepEqual(JSON.parse(recibidas[0]?.cuerpo.toString('utf8') ?? ''), { usuario: 'laura', pedidoId: 'P-0004', ficha: FICHAS.en_plantilla });
      assert.deepEqual(JSON.parse(recibidas[1]?.cuerpo.toString('utf8') ?? ''), { usuario: null, pedidoId: 'P-9999', ficha: null });
    },
  );
  for (const m of [responder(500, '{}'), responder(200, 'no es json'), responder(200, '{"clase":"permitido"}'), responder(200, '{"clase":"ok","campos":["x"]}')]) {
    await conServidor(m, async (url) => {
      const avisos: string[] = [];
      assert.deepEqual(await decisorHttp({ url, secreto: SECRETO, tiempoMs: 200 }, (l) => avisos.push(l)).campos('carla', 'P-0004', FICHAS.en_plantilla), []);
      assert.deepEqual(avisos, [AVISO_DECISOR]);
    });
  }
});
