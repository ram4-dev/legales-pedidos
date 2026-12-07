import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import {
  CABECERA_FIRMA, VENTANA_FIRMA_S, ENTORNO_SECRETO, TIEMPO_MAXIMO_MS, RUTA_HECHOS, rutaFicha, rutaDetalle, rutaHechos,
  respuestaFicha, respuestaDetalle, lecturaHechosPermisos, llamarInterno, fuenteHechosHttp, firmarPedido, verificarFirma,
  FICHAS,
} from '../../src/contrato/index.ts';
import type { DetallePedido, VerificacionFirma, FuenteHechos, HechoPermisos, RespuestaFicha } from '../../src/contrato/index.ts';

const SECRETO = 'secreto-e2e-4b9d';
const TRAMPA = 'contenido-trampa-7f3a';

const DETALLE_P0004: DetallePedido = {
  contenido: {
    campos: { contraparte: 'Acme SA', objeto_servicio: 'evaluar integracion' },
    versiones: [{
      pedidoId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 17, subidoPor: 'carla', en: '2026-12-01T09:08:00.000Z',
      link: 'interno:documentos/P-0004/v1',
    }],
  },
  adjuntos: [{ nombre: 'borrador.docx', tipoMime: 'application/msword', bytes: 2048 }],
};

const HECHO: HechoPermisos = { id: 'permisos:1', origen: 'permisos', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0004', usuario: 'carla', accion: 'acceso_permitido' };

type Manejador = (req: IncomingMessage, res: ServerResponse) => void;
interface Recibida { readonly url: string; readonly firma: string | string[] | undefined; readonly verificacion: VerificacionFirma; readonly crudos: readonly string[] }
interface Servidor { readonly url: string; readonly puerto: number; readonly recibidas: Recibida[]; cerrar(): Promise<void> }

async function servidor(manejador: Manejador): Promise<Servidor> {
  const recibidas: Servidor['recibidas'] = [];
  const s: Server = createServer((req, res) => {
    const firma = req.headers[CABECERA_FIRMA];
    void verificarFirma(firma, SECRETO, req.method ?? '', req.url ?? '').then((verificacion) => {
      recibidas.push({ url: req.url ?? '', firma, verificacion, crudos: req.rawHeaders });
      manejador(req, res);
    });
  });
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const puerto = (s.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${puerto}`, puerto, recibidas,
    cerrar: () => new Promise<void>((r) => { s.close(() => { r(); }); s.closeAllConnections(); }),
  };
}

const json = (status: number, cuerpo: unknown): Manejador => (_req, res) => {
  const t = JSON.stringify(cuerpo);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(t);
};

async function conServidor(m: Manejador, f: (s: Servidor) => Promise<void>): Promise<void> {
  const s = await servidor(m);
  try { await f(s); } finally { await s.cerrar(); }
}

async function puertoCerrado(): Promise<string> {
  const s = await servidor(json(200, {}));
  const url = s.url;
  await s.cerrar();
  return url;
}

test('CA-H1: servicios.ts exporta el header de firma, la ventana, la variable, el tiempo máximo y las rutas internas con el ID y el cursor codificados', () => {
  assert.equal(CABECERA_FIRMA, 'x-firma-servicio');
  assert.equal(VENTANA_FIRMA_S, 60);
  assert.equal(ENTORNO_SECRETO, 'SECRETO_SERVICIOS');
  assert.equal(TIEMPO_MAXIMO_MS, 2000);
  assert.equal(rutaFicha('P-0004'), '/interno/pedidos/P-0004/ficha');
  assert.equal(rutaDetalle('P-0004'), '/interno/pedidos/P-0004/detalle');
  assert.equal(rutaFicha('a/b'), '/interno/pedidos/a%2Fb/ficha');
  assert.equal(rutaDetalle('a/b'), '/interno/pedidos/a%2Fb/detalle');
  assert.equal(RUTA_HECHOS, '/interno/permisos/hechos');
  assert.equal(rutaHechos(null), RUTA_HECHOS);
  assert.equal(rutaHechos('permisos:3'), '/interno/permisos/hechos?desde=permisos%3A3');
});

test('CA-H2: no_existe es un 200 con clase no_existe, y un 404 de app es rechazado, no no_existe', async () => {
  await conServidor(json(200, { clase: 'no_existe' }), async (s) => {
    const l = await llamarInterno({ url: s.url, secreto: SECRETO }, rutaFicha('P-9999'));
    assert.equal(l.clase, 'ok');
    assert.deepEqual(respuestaFicha(l.clase === 'ok' ? l.cuerpo : undefined, 'P-9999'), { clase: 'no_existe' });
  });
  await conServidor(json(404, { error: 'no encontrado' }), async (s) => {
    assert.deepEqual(await llamarInterno({ url: s.url, secreto: SECRETO }, rutaFicha('P-9999')), { clase: 'falla', falla: 'rechazado' });
  });
  // @ts-expect-error 'no_encontrado' no es una clase de RespuestaFicha
  const mala: RespuestaFicha = { clase: 'no_encontrado' };
  assert.equal(mala.clase, 'no_encontrado');
});

test('CA-H3: respuestaFicha copia la ficha válida sin claves extra y devuelve undefined ante cualquier pieza inválida', () => {
  const ficha = FICHAS.en_triage;
  const entrada = { clase: 'ok', ficha: { ...ficha, contenido: TRAMPA }, extra: TRAMPA };
  const r = respuestaFicha(entrada, 'P-0003');
  assert.deepEqual(r, { clase: 'ok', ficha });
  assert.notEqual(r?.clase === 'ok' ? r.ficha : undefined, ficha);
  assert.ok(!JSON.stringify(r).includes(TRAMPA));
  assert.deepEqual(respuestaFicha({ clase: 'no_existe' }, 'P-0003'), { clase: 'no_existe' });
  const con = (cambio: Record<string, unknown>): unknown => ({ clase: 'ok', ficha: { ...ficha, ...cambio } });
  const casos: readonly (readonly [string, unknown])[] = [
    ['no es un objeto', 'texto'], ['null', null], ['lista', []], ['clase desconocida', { clase: 'otra', ficha }],
    ['falta ficha', { clase: 'ok' }], ['ficha no es objeto', { clase: 'ok', ficha: 3 }],
    ['id de otro pedido', con({ id: 'P-0004' })], ['estado desconocido', con({ estado: 'inventado' })],
    ['responsable numérico', con({ responsable: 3 })], ['responsable ausente', con({ responsable: undefined })],
    ['falta no es lista', con({ falta: 'contraparte' })], ['falta con nombre desconocido', con({ falta: ['inventado'] })],
    ['solicitantes no es lista', con({ solicitantes: 'a@empresa.test' })], ['solicitantes con número', con({ solicitantes: ['a@empresa.test', 3] })],
  ];
  for (const [d, e] of casos) assert.equal(respuestaFicha(e, 'P-0003'), undefined, d);
  assert.deepEqual(respuestaFicha(con({ responsable: null }), 'P-0003'), { clase: 'ok', ficha: { ...ficha, responsable: null } });
});

test('CA-H4: respuestaDetalle copia el detalle válido sin claves extra y devuelve undefined ante campos, versiones, links o adjuntos inválidos', () => {
  const sucio = {
    clase: 'ok', texto: TRAMPA,
    detalle: {
      texto: TRAMPA,
      contenido: {
        cuerpo: TRAMPA,
        campos: { ...DETALLE_P0004.contenido.campos, texto: TRAMPA },
        versiones: [{ ...DETALLE_P0004.contenido.versiones[0], contenido: TRAMPA }],
      },
      adjuntos: [{ ...DETALLE_P0004.adjuntos[0], datos: TRAMPA }],
    },
  };
  const r = respuestaDetalle(sucio, 'P-0004');
  assert.deepEqual(r, { clase: 'ok', detalle: DETALLE_P0004 });
  assert.notEqual(r?.clase === 'ok' ? r.detalle : undefined, DETALLE_P0004);
  assert.ok(!JSON.stringify(r).includes(TRAMPA));
  assert.deepEqual(respuestaDetalle({ clase: 'no_existe' }, 'P-0004'), { clase: 'no_existe' });

  const version = DETALLE_P0004.contenido.versiones[0];
  const adj = DETALLE_P0004.adjuntos[0];
  const con = (d: Record<string, unknown>): unknown => ({
    clase: 'ok',
    detalle: { contenido: { campos: DETALLE_P0004.contenido.campos, versiones: [version], ...(d.contenido as object | undefined) }, adjuntos: [adj], ...(d.raiz as object | undefined) },
  });
  const v = (c: Record<string, unknown>): unknown => con({ contenido: { versiones: [{ ...version, ...c }] } });
  const casos: readonly (readonly [string, unknown])[] = [
    ['no es un objeto', 3], ['clase desconocida', { clase: 'x' }], ['falta detalle', { clase: 'ok' }], ['sin contenido', { clase: 'ok', detalle: { adjuntos: [] } }],
    ['contraparte numérica', con({ contenido: { campos: { contraparte: 3 } } })], ['plazo numérico', con({ contenido: { campos: { plazo: 7 } } })],
    ['campos no es objeto', con({ contenido: { campos: 'x' } })], ['versiones no es lista', con({ contenido: { versiones: {} } })],
    ['pedidoId distinto', v({ pedidoId: 'P-0003' })], ['version 0', v({ version: 0, link: 'interno:documentos/P-0004/v0' })],
    ['version fraccionaria', v({ version: 1.5 })], ['bytes negativos', v({ bytes: -1 })], ['bytes fraccionarios', v({ bytes: 1.5 })],
    ['sha256 numérico', v({ sha256: 1 })], ['subidoPor numérico', v({ subidoPor: 1 })], ['en numérico', v({ en: 1 })],
    ['link https', v({ link: 'https://empresa.test/doc' })], ['link de otra versión', v({ link: 'interno:documentos/P-0004/v2' })],
    ['link de otro pedido', v({ link: 'interno:documentos/P-0003/v1' })],
    ['adjuntos no es lista', con({ raiz: { adjuntos: 'x' } })], ['adjunto sin nombre', con({ raiz: { adjuntos: [{ tipoMime: 'a/b', bytes: 1 }] } })],
    ['adjunto sin tipoMime', con({ raiz: { adjuntos: [{ nombre: 'a', bytes: 1 }] } })], ['adjunto con bytes negativos', con({ raiz: { adjuntos: [{ ...adj, bytes: -1 }] } })],
    ['adjunto null', con({ raiz: { adjuntos: [null] } })],
  ];
  for (const [d, e] of casos) assert.equal(respuestaDetalle(e, 'P-0004'), undefined, d);
});

test('CA-H5: lecturaHechosPermisos acepta ok y cursor_invalido y rechaza hechos con otra forma o una clave de más', () => {
  assert.deepEqual(lecturaHechosPermisos({ clase: 'cursor_invalido' }), { clase: 'cursor_invalido' });
  const ok = { clase: 'ok', hechos: [HECHO, { ...HECHO, id: 'permisos:2', usuario: null, accion: 'acceso_denegado' }], cursor: 'permisos:2' };
  const r = lecturaHechosPermisos(ok);
  assert.deepEqual(r, ok);
  assert.notEqual(r?.clase === 'ok' ? r.hechos[0] : undefined, HECHO);
  assert.deepEqual(lecturaHechosPermisos({ clase: 'ok', hechos: [], cursor: null }), { clase: 'ok', hechos: [], cursor: null });
  const con = (c: Record<string, unknown>): unknown => ({ clase: 'ok', hechos: [{ ...HECHO, ...c }], cursor: 'permisos:1' });
  const casos: readonly (readonly [string, unknown])[] = [
    ['no es objeto', null], ['clase desconocida', { clase: 'x' }], ['hechos no es lista', { clase: 'ok', hechos: {}, cursor: null }],
    ['cursor numérico', { clase: 'ok', hechos: [], cursor: 3 }], ['cursor ausente', { clase: 'ok', hechos: [] }],
    ['séptima clave', con({ cuerpo: TRAMPA })], ['falta una clave', { clase: 'ok', hechos: [{ id: 'permisos:1', origen: 'permisos', en: HECHO.en, pedidoId: 'P-1', usuario: null }], cursor: null }],
    ['id de otro origen', con({ id: 'intake:1' })], ['id mal formado', con({ id: 'permisos:0' })], ['id numérico', con({ id: 1 })],
    ['origen distinto', con({ origen: 'gestor' })], ['en no es fecha', con({ en: 'ayer' })], ['en numérico', con({ en: 5 })],
    ['pedidoId numérico', con({ pedidoId: 4 })], ['pedidoId vacío', con({ pedidoId: '' })], ['pedidoId fuera de formato', con({ pedidoId: 'P-1' })], ['usuario numérico', con({ usuario: 4 })], ['accion desconocida', con({ accion: 'borrado' })],
    ['hecho no es objeto', { clase: 'ok', hechos: ['x'], cursor: null }],
  ];
  for (const [d, e] of casos) assert.equal(lecturaHechosPermisos(e), undefined, d);
});

test('CA-H6: llamarInterno hace GET firmado y clasifica puerto cerrado, silencio, cuerpo colgado, 404, 500, JSON inválido y secreto vacío sin rechazar', async () => {
  await conServidor(json(200, { a: 1 }), async (s) => {
    assert.deepEqual(await llamarInterno({ url: s.url, secreto: SECRETO }, '/x?y=1'), { clase: 'ok', cuerpo: { a: 1 } });
    assert.equal(s.recibidas.length, 1);
    assert.equal(s.recibidas[0]?.url, '/x?y=1');
    assert.equal(s.recibidas[0]?.verificacion, 'valida');
    assert.equal(s.recibidas[0]?.crudos.filter((h) => h.toLowerCase() === CABECERA_FIRMA).length, 1);
  });
  assert.deepEqual(await llamarInterno({ url: await puertoCerrado(), secreto: SECRETO }, '/x'), { clase: 'falla', falla: 'sin_respuesta' });
  const lentos: readonly (readonly [string, Manejador])[] = [
    ['silencio', () => { /* nunca contesta */ }],
    ['cuerpo colgado', (_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); }],
  ];
  for (const [d, m] of lentos) {
    await conServidor(m, async (s) => {
      const ini = Date.now();
      assert.deepEqual(await llamarInterno({ url: s.url, secreto: SECRETO, tiempoMs: 200 }, '/x'), { clase: 'falla', falla: 'tiempo_agotado' }, d);
      assert.ok(Date.now() - ini < 1500, d);
    });
  }
  for (const status of [404, 500]) {
    await conServidor(json(status, { error: 'x' }), async (s) => {
      assert.deepEqual(await llamarInterno({ url: s.url, secreto: SECRETO }, '/x'), { clase: 'falla', falla: 'rechazado' }, String(status));
    });
  }
  await conServidor((_req, res) => { res.writeHead(200); res.end('no es json'); }, async (s) => {
    assert.deepEqual(await llamarInterno({ url: s.url, secreto: SECRETO }, '/x'), { clase: 'falla', falla: 'fuera_de_contrato' });
  });
  await conServidor(json(200, {}), async (s) => {
    assert.deepEqual(await llamarInterno({ url: s.url, secreto: '' }, '/x'), { clase: 'falla', falla: 'rechazado' });
    assert.deepEqual(s.recibidas, []);
  });
});

test('CA-H7: llamarInterno no sigue un 302 y el segundo servidor no recibe nada', async () => {
  await conServidor(json(200, { clase: 'no_existe' }), async (destino) => {
    await conServidor((_req, res) => { res.writeHead(302, { location: `${destino.url}/robado` }); res.end(); }, async (origen) => {
      assert.deepEqual(await llamarInterno({ url: origen.url, secreto: SECRETO }, '/x'), { clase: 'falla', falla: 'sin_respuesta' });
      assert.equal(origen.recibidas.length, 1);
      assert.deepEqual(destino.recibidas, []);
    });
  });
});

test('CA-H8: fuenteHechosHttp pide los hechos con el cursor en la query, devuelve la lectura validada y rechaza con permisos: <falla>', async () => {
  const lectura = { clase: 'ok', hechos: [HECHO], cursor: 'permisos:1' };
  await conServidor(json(200, lectura), async (s) => {
    const f = fuenteHechosHttp({ url: s.url, secreto: SECRETO });
    assert.deepEqual(await f.leerDesde(null), lectura);
    assert.deepEqual(await f.leerDesde('permisos:2'), lectura);
    assert.deepEqual(s.recibidas.map((r) => [r.url, r.verificacion]), [
      ['/interno/permisos/hechos', 'valida'],
      ['/interno/permisos/hechos?desde=permisos%3A2', 'valida'],
    ]);
  });
  await conServidor(json(200, lectura), async (s) => {
    assert.deepEqual(await fuenteHechosHttp({ url: `${s.url}/`, secreto: SECRETO }).leerDesde(null), lectura);
    assert.deepEqual(s.recibidas.map((r) => [r.url, r.verificacion]), [['/interno/permisos/hechos', 'valida']]);
  });
  await conServidor(json(200, { clase: 'cursor_invalido' }), async (s) => {
    assert.deepEqual(await fuenteHechosHttp({ url: s.url, secreto: SECRETO }).leerDesde('permisos:9'), { clase: 'cursor_invalido' });
  });
  const f = (url: string, tiempoMs?: number): FuenteHechos<HechoPermisos> => fuenteHechosHttp(tiempoMs === undefined ? { url, secreto: SECRETO } : { url, secreto: SECRETO, tiempoMs });
  await assert.rejects(f(await puertoCerrado()).leerDesde(null), { message: 'permisos: sin_respuesta' });
  await conServidor(() => { /* silencio */ }, async (s) => {
    await assert.rejects(f(s.url, 200).leerDesde(null), { message: 'permisos: tiempo_agotado' });
  });
  await conServidor(json(404, { error: 'no encontrado' }), async (s) => {
    await assert.rejects(f(s.url).leerDesde(null), { message: 'permisos: rechazado' });
  });
  await conServidor(json(200, { clase: 'ok', hechos: [{ ...HECHO, cuerpo: TRAMPA }], cursor: null }), async (s) => {
    await assert.rejects(f(s.url).leerDesde(null), { message: 'permisos: fuera_de_contrato' });
  });
});

test('CA-H8: fuenteHechosHttp cumple FuenteHechos<HechoPermisos> (typecheck)', () => {
  const fuente: FuenteHechos<HechoPermisos> = fuenteHechosHttp({ url: 'http://127.0.0.1:1', secreto: SECRETO });
  assert.equal(typeof fuente.leerDesde, 'function');
});

test('CA-H20: ni la falla de llamarInterno ni el error de fuenteHechosHttp contienen el secreto, la firma ni la URL', async () => {
  const destinos: Servidor[] = [];
  const urls: string[] = [await puertoCerrado()];
  const manejadores: Manejador[] = [json(404, {}), json(500, {}), (_q, r) => { r.writeHead(200); r.end('x'); }, () => { /* silencio */ }];
  const salidas: string[] = [];
  try {
    for (const m of manejadores) { const s = await servidor(m); destinos.push(s); urls.push(s.url); }
    for (const url of urls) {
      const d = { url, secreto: SECRETO, tiempoMs: 200 };
      const l = await llamarInterno(d, RUTA_HECHOS);
      const e = await fuenteHechosHttp(d).leerDesde(null).then(() => 'sin error', (x: unknown) => (x instanceof Error ? x.message : String(x)));
      for (const salida of [JSON.stringify(l), e]) {
        assert.ok(!salida.includes(SECRETO), salida);
        assert.ok(!salida.includes(url), salida);
        assert.ok(!salida.includes('127.0.0.1'), salida);
        salidas.push(salida);
      }
    }
    const firmas = destinos.flatMap((s) => s.recibidas.map((r) => (typeof r.firma === 'string' ? r.firma : '')));
    assert.ok(firmas.length > 0);
    for (const firma of firmas) {
      assert.notEqual(firma, '');
      const f = firma.split('f=')[1] ?? '';
      for (const salida of salidas) assert.ok(!salida.includes(firma) && !salida.includes(f), salida);
    }
  } finally {
    await Promise.all(destinos.map((s) => s.cerrar()));
  }
});

const T0 = 1765100000;
const RUTA0 = '/interno/pedidos/P-0004/ficha';
const FIRMA0 = 't=1765100000,f=bfc62904c27b1e07b07c409e5df732ce62b14af5b851a6a4ba42509edd6d1400';

test('CA-H25: firmarPedido da t=<t>,f=<hex> igual a createHmac sobre v1, método, ruta y t, sin el secreto, y rechaza con secreto vacío', async () => {
  assert.equal(await firmarPedido(SECRETO, 'GET', RUTA0, T0), FIRMA0);
  const esperada = createHmac('sha256', SECRETO).update(`v1\nGET\n${RUTA0}\n${T0}`).digest('hex');
  assert.equal(FIRMA0, `t=${T0},f=${esperada}`);
  assert.ok(!FIRMA0.includes(SECRETO));
  const ahora = await firmarPedido(SECRETO, 'GET', RUTA0);
  const t = Number(/^t=(\d+),f=[0-9a-f]{64}$/.exec(ahora)?.[1]);
  assert.ok(Math.abs(t - Math.floor(Date.now() / 1000)) <= 1);
  await assert.rejects(firmarPedido('', 'GET', '/x', 1));
});

test('CA-H26: verificarFirma acepta solo el formato exacto del mismo pedido dentro de ±60 s y da invalida sin rechazar en cualquier otro caso', async () => {
  const f = FIRMA0.split('f=')[1] ?? '';
  const tabla: readonly (readonly [string, unknown, string, string, number, string, VerificacionFirma])[] = [
    ['válida en t', FIRMA0, 'GET', RUTA0, T0, SECRETO, 'valida'],
    ['válida en t + 60', FIRMA0, 'GET', RUTA0, T0 + 60, SECRETO, 'valida'],
    ['válida en t - 60', FIRMA0, 'GET', RUTA0, T0 - 60, SECRETO, 'valida'],
    ['undefined', undefined, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['vacío', '', 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['lista', [FIRMA0], 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['repetido', `${FIRMA0}, ${FIRMA0}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['espacio antes', ` ${FIRMA0}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['espacio después', `${FIRMA0} `, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['todo en mayúsculas', FIRMA0.toUpperCase(), 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['f en mayúsculas', `t=${T0},f=${f.toUpperCase()}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['orden f,t', `f=${f},t=${T0}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['campo de más', `${FIRMA0},x=1`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['t negativo', `t=-${T0},f=${f}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['t decimal', `t=${T0}.0,f=${f}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['t científico', `t=1.7651e9,f=${f}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['t con ceros a la izquierda', `t=0${T0},f=${f}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['t con 13 dígitos', `t=1765100000000,f=${f}`, 'GET', RUTA0, 1765100000000, SECRETO, 'invalida'],
    ['f de 63', `t=${T0},f=${f.slice(0, -1)}`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['f de 65', `t=${T0},f=${f}0`, 'GET', RUTA0, T0, SECRETO, 'invalida'],
    ['otro método', FIRMA0, 'HEAD', RUTA0, T0, SECRETO, 'invalida'],
    ['otra ruta', FIRMA0, 'GET', '/interno/pedidos/P-0004/detalle', T0, SECRETO, 'invalida'],
    ['misma ruta con query', FIRMA0, 'GET', `${RUTA0}?x=1`, T0, SECRETO, 'invalida'],
    ['t cambiado con el mismo f', `t=${T0 + 1},f=${f}`, 'GET', RUTA0, T0 + 1, SECRETO, 'invalida'],
    ['otro secreto', FIRMA0, 'GET', RUTA0, T0, 'otro-secreto', 'invalida'],
    ['ahora = t + 61', FIRMA0, 'GET', RUTA0, T0 + 61, SECRETO, 'invalida'],
    ['ahora = t - 61', FIRMA0, 'GET', RUTA0, T0 - 61, SECRETO, 'invalida'],
    ['secreto vacío', FIRMA0, 'GET', RUTA0, T0, '', 'invalida'],
  ];
  for (const [d, valor, metodo, ruta, ahora, secreto, esperado] of tabla) {
    assert.equal(await verificarFirma(valor, secreto, metodo, ruta, ahora), esperado, d);
  }
});

test('CA-H27: llamarInterno firma la ruta tal como llega a req.url, también con barras codificadas, no ASCII, query y ..', async () => {
  await conServidor(json(200, {}), async (s) => {
    const rutas = [rutaFicha('P-0004'), rutaFicha('a/b'), rutaDetalle('ñ x'), rutaHechos('permisos:3'), rutaFicha('..'), `${RUTA_HECHOS}?`, `${RUTA_HECHOS}?#f`];
    for (const r of rutas) assert.deepEqual(await llamarInterno({ url: s.url, secreto: SECRETO }, r), { clase: 'ok', cuerpo: {} }, r);
    assert.deepEqual(s.recibidas.map((r) => r.verificacion), rutas.map(() => 'valida'));
    assert.equal(s.recibidas[4]?.url, '/interno/ficha');
    assert.equal(s.recibidas[5]?.url, `${RUTA_HECHOS}?`);   // query vacía: el ? viaja y tiene que estar firmado
  });
});

test('CA-H28: llamarInterno y fuenteHechosHttp no mandan el secreto en ningún header ni en la URL, y el contrato no menciona x-secreto-servicio', async () => {
  await conServidor(json(200, { clase: 'cursor_invalido' }), async (s) => {
    await llamarInterno({ url: s.url, secreto: SECRETO }, rutaFicha('P-0004'));
    await fuenteHechosHttp({ url: s.url, secreto: SECRETO }).leerDesde('permisos:2');
    assert.equal(s.recibidas.length, 2);
    for (const r of s.recibidas) {
      const visto = `${r.crudos.join('\n')}\n${r.url}`.toLowerCase();
      assert.ok(!visto.includes(SECRETO), visto);
      assert.ok(!visto.includes('x-secreto-servicio'), visto);
    }
  });
  const dir = new URL('../../src/contrato/', import.meta.url);
  for (const nombre of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const t = readFileSync(new URL(nombre, dir), 'utf8');
    assert.ok(!t.includes('x-secreto-servicio') && !t.includes('CABECERA_SECRETO'), nombre);
  }
});

test('CA-H19: verificarFirma usa crypto.subtle.verify y nunca calcula la firma esperada para compararla a mano', () => {
  const fuente = readFileSync(new URL('../../src/contrato/servicios.ts', import.meta.url), 'utf8');
  const i = fuente.indexOf('export async function verificarFirma');
  assert.notEqual(i, -1);
  const cuerpo = fuente.slice(i, fuente.indexOf('\n}\n', i));
  assert.ok(cuerpo.includes('crypto.subtle.verify('));
  for (const prohibido of ['crypto.subtle.sign(', 'hex(', '.includes(']) assert.ok(!cuerpo.includes(prohibido), prohibido);
});

test('CA-H19: la versión de Node compara HMAC en tiempo constante (24.15 o más en la 24, o 26 o más)', () => {
  const [ma = 0, mi = 0] = process.versions.node.split('.').map(Number);
  assert.ok(ma >= 26 || (ma === 24 && mi >= 15), 'subtle.verify de HMAC compara con memcmp en esta versión de Node; usar 26 o superior');
});
