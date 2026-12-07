import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  CABECERA_FIRMA, firmarConCuerpo, firmarPedido, lecturaHechosPermisos, llamarInterno, verificarFirma, verificarFirmaConCuerpo,
} from '../../src/contrato/index.ts';
import type { VerificacionFirma } from '../../src/contrato/index.ts';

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
  const fuente = readFileSync(new URL('../../src/contrato/servicios.ts', import.meta.url), 'utf8');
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
