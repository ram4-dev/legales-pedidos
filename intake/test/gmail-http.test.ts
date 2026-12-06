import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearClienteGmail, ErrorGmail, TIEMPO_MAXIMO_MS } from '../src/fuentes/gmail-http.ts';
import type { CodigoErrorGmail, DependenciasHttp } from '../src/fuentes/gmail-http.ts';
import { HistorialVencido } from '../src/fuentes/gmail.ts';
import { BuzonFalso, fetchDeBuzon } from './buzon-falso.ts';

const ID = 'id-cliente-de-prueba', SECRETO = 'secreto-de-prueba-no-real', REFRESH = 'refresh-de-prueba-no-real';
const ACCESO = 'acceso-de-prueba-no-real';
const CRED = { clientId: ID, clientSecret: SECRETO, refreshToken: REFRESH };
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ASUNTO = 'Asunto: NDA con Acme Logística S.A.';

interface Pedido { metodo: string; url: string; cabeceras: Headers; cuerpo: string; señal: AbortSignal | undefined }
type Paso = Response | Error | (() => Response);

const json = (estado: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } });
const token = () => json(200, { access_token: ACCESO, expires_in: 3599, token_type: 'Bearer' });
const razon = (estado: number, reason: string) =>
  json(estado, { error: { code: estado, message: `${ASUNTO} ${SECRETO}`, errors: [{ reason, message: ASUNTO }] } });

// fetch falso: devuelve el paso n y anota cada pedido.
function guion(pasos: Paso[]): { fetch: typeof fetch; pedidos: Pedido[] } {
  const pedidos: Pedido[] = [];
  const f: typeof fetch = async (entrada, init) => {
    pedidos.push({
      metodo: init?.method ?? 'GET',
      url: String(entrada),
      cabeceras: new Headers(init?.headers),
      cuerpo: init?.body === undefined || init.body === null ? '' : String(init.body),
      señal: init?.signal ?? undefined,
    });
    const paso = pasos.shift();
    if (paso === undefined) throw new Error('guion agotado');
    if (paso instanceof Error) throw paso;
    return typeof paso === 'function' ? paso() : paso;
  };
  return { fetch: f, pedidos };
}

function armar(pasos: Paso[], extra: DependenciasHttp = {}) {
  const g = guion(pasos);
  const esperas: { ms: number; señal: AbortSignal | undefined }[] = [];
  const cliente = crearClienteGmail(CRED, {
    fetch: g.fetch,
    esperar: async (ms, señal) => { esperas.push({ ms, señal }); },
    azar: () => 0,
    ...extra,
  });
  return { cliente, pedidos: g.pedidos, esperas, ms: () => esperas.map((e) => e.ms) };
}

async function falla(p: Promise<unknown>, codigo: CodigoErrorGmail, mensaje?: string): Promise<ErrorGmail> {
  let error: ErrorGmail | undefined;
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ErrorGmail, `se esperaba ErrorGmail y llegó ${String(e)}`);
    assert.equal(e.codigo, codigo);
    if (mensaje !== undefined) assert.equal(e.message, mensaje);
    error = e;
    return true;
  });
  assert.ok(error !== undefined);
  return error;
}

test('CA-G17: arma los pedidos a Gmail y al endpoint de token, reusa el access token y no propaga snippet', async () => {
  const { cliente, pedidos } = armar([
    token(),
    json(200, { emailAddress: 'legales@empresa.test', historyId: '1005' }),
    json(200, {
      history: [
        { id: '1001', messagesAdded: [{ message: { id: 'm1', threadId: 'm1', labelIds: ['INBOX'] } }] },
        { id: '1002', labelsAdded: [{ message: { id: 'm2', labelIds: ['INBOX', 'UNREAD'] }, labelIds: ['INBOX'] }] },
        { id: '1003', labelsAdded: [{ message: { id: 'm3', labelIds: ['STARRED'] }, labelIds: ['STARRED'] }] },
      ],
      historyId: '1005',
      nextPageToken: 'p3',
    }),
    json(200, { messages: [{ id: 'r2', threadId: 'r2' }, { id: 'r1', threadId: 'r1' }], nextPageToken: 'mas', resultSizeEstimate: 2 }),
    json(200, { id: 'a/b', threadId: 'a/b', labelIds: ['INBOX'], snippet: ASUNTO, sizeEstimate: 10, raw: 'RnJvbTogeA' }),
  ]);

  assert.equal(await cliente.historyIdActual(), '1005');
  assert.deepEqual(await cliente.historial('1000', 'p2'), { ids: ['m1', 'm2'], historyId: '1005', siguiente: 'p3' });
  assert.deepEqual(await cliente.recientes(500), { ids: ['r2', 'r1'], hayMas: true });
  const m = await cliente.mensajeRaw('a/b');
  assert.deepEqual(m, { id: 'a/b', labelIds: ['INBOX'], raw: 'RnJvbTogeA' });
  assert.deepEqual(Object.keys(m ?? {}).sort(), ['id', 'labelIds', 'raw']);

  const [canje, perfil, historial, lista, mensaje] = pedidos;
  assert.equal(pedidos.length, 5);
  assert.equal(pedidos.filter((p) => p.url === URL_TOKEN).length, 1);
  assert.equal(canje?.metodo, 'POST');
  assert.equal(canje?.url, URL_TOKEN);
  const cuerpo = new URLSearchParams(canje?.cuerpo);
  assert.equal(cuerpo.get('grant_type'), 'refresh_token');
  assert.equal(cuerpo.get('client_id'), ID);
  assert.equal(cuerpo.get('client_secret'), SECRETO);
  assert.equal(cuerpo.get('refresh_token'), REFRESH);

  for (const p of [perfil, historial, lista, mensaje]) {
    assert.equal(p?.metodo, 'GET');
    assert.equal(p?.cabeceras.get('authorization'), `Bearer ${ACCESO}`);
    assert.ok(!p?.url.includes(ACCESO));
  }
  assert.equal(perfil?.url, `${API}/profile`);

  const h = new URL(historial?.url ?? '');
  assert.equal(`${h.origin}${h.pathname}`, `${API}/history`);
  assert.equal(h.searchParams.get('startHistoryId'), '1000');
  assert.equal(h.searchParams.get('labelId'), 'INBOX');
  assert.deepEqual(h.searchParams.getAll('historyTypes'), ['messageAdded', 'labelAdded']);
  assert.equal(h.searchParams.get('maxResults'), '500');
  assert.equal(h.searchParams.get('pageToken'), 'p2');

  const l = new URL(lista?.url ?? '');
  assert.equal(`${l.origin}${l.pathname}`, `${API}/messages`);
  assert.equal(l.searchParams.get('labelIds'), 'INBOX');
  assert.equal(l.searchParams.get('maxResults'), '500');

  assert.equal(mensaje?.url, `${API}/messages/a%2Fb?format=raw`);
});

test('CA-G17: sin pageToken ni nextPageToken no hay siguiente ni hayMas', async () => {
  const { cliente, pedidos } = armar([
    token(),
    json(200, { historyId: '1000' }),
    json(200, { resultSizeEstimate: 0 }),
  ]);
  assert.deepEqual(await cliente.historial('1000'), { ids: [], historyId: '1000' });
  assert.deepEqual(await cliente.recientes(3), { ids: [], hayMas: false });
  assert.equal(new URL(pedidos[1]?.url ?? '').searchParams.has('pageToken'), false);
  assert.equal(new URL(pedidos[2]?.url ?? '').searchParams.get('maxResults'), '3');
});

test('CA-G18: 429, 5xx, 403 por tasa y errores de red se reintentan con backoff 1, 2, 4 y 8 s más jitter, hasta 5 intentos', async () => {
  const perfil = () => json(200, { historyId: '1005' });

  const a = armar([token(), json(429, {}), json(503, {}), perfil()]);
  assert.equal(await a.cliente.historyIdActual(), '1005');
  assert.deepEqual(a.ms(), [1000, 2000]);

  for (const estado of [500, 502, 504]) {
    const r = armar([token(), json(estado, {}), perfil()]);
    assert.equal(await r.cliente.historyIdActual(), '1005');
    assert.deepEqual(r.ms(), [1000], `HTTP ${estado}`);
  }

  const b = armar([token(), ...Array.from({ length: 5 }, () => json(500, { error: { message: ASUNTO } })), perfil()]);
  await falla(b.cliente.historyIdActual(), 'cuota_o_servidor', 'Gmail: cuota_o_servidor (HTTP 500)');
  assert.deepEqual(b.ms(), [1000, 2000, 4000, 8000]);
  assert.equal(b.pedidos.length, 6);

  const c = armar([token(), json(429, {}), perfil()], { azar: () => 0.5 });
  await c.cliente.historyIdActual();
  assert.deepEqual(c.ms(), [1500]);

  const d = armar([token(), ...Array.from({ length: 5 }, () => new TypeError('fetch failed'))]);
  await falla(d.cliente.historyIdActual(), 'red', 'Gmail: red');
  assert.deepEqual(d.ms(), [1000, 2000, 4000, 8000]);

  const e = armar([token(), new DOMException('tiempo', 'TimeoutError'), perfil()]);
  assert.equal(await e.cliente.historyIdActual(), '1005');
  assert.deepEqual(e.ms(), [1000]);
  const e5 = armar([token(), ...Array.from({ length: 5 }, () => new DOMException('tiempo', 'TimeoutError'))]);
  await falla(e5.cliente.historyIdActual(), 'red', 'Gmail: red');

  for (const reason of ['rateLimitExceeded', 'userRateLimitExceeded']) {
    const f = armar([token(), razon(403, reason), perfil()]);
    assert.equal(await f.cliente.historyIdActual(), '1005');
    assert.deepEqual(f.ms(), [1000], reason);
  }

  const g = armar([json(503, {}), token(), perfil()]);
  assert.equal(await g.cliente.historyIdActual(), '1005');
  assert.deepEqual(g.ms(), [1000]);
  assert.deepEqual(g.pedidos.map((p) => p.url), [URL_TOKEN, URL_TOKEN, `${API}/profile`]);

  const h = armar([token(), json(500, {}), json(200, { historyId: '1005' })], { intentos: 1 });
  await falla(h.cliente.historyIdActual(), 'cuota_o_servidor');
  assert.deepEqual(h.ms(), []);
});

test('CA-G18: el tiempo máximo por pedido es de 30 s', () => {
  assert.equal(TIEMPO_MAXIMO_MS, 30_000);
});

test('CA-G18: cada pedido lleva su propio tiempo máximo, que vence como error de red sin abortar la señal del proceso', async () => {
  // fetch colgado: solo termina cuando se aborta su signal. La guarda (ms) evita colgar el test si no hay tiempo máximo.
  const colgado = (señales: AbortSignal[]): typeof fetch => async (_entrada, init) => {
    const s = init?.signal ?? undefined;
    if (s === undefined || s === null) throw new Error('pedido sin signal');
    señales.push(s);
    return new Promise<Response>((ok, mal) => {
      const guarda = setTimeout(() => ok(token()), 500);
      s.addEventListener('abort', () => { clearTimeout(guarda); mal(s.reason); }, { once: true });
    });
  };

  const sinSeñal: AbortSignal[] = [];
  const a = crearClienteGmail(CRED, { fetch: colgado(sinSeñal), esperar: async () => {}, intentos: 1, tiempoMaximo: 5 });
  await falla(a.historyIdActual(), 'red', 'Gmail: red');
  assert.equal(sinSeñal.length, 1);
  assert.equal(sinSeñal[0]?.aborted, true);
  assert.equal((sinSeñal[0]?.reason as Error).name, 'TimeoutError');

  const proceso = new AbortController();
  const conSeñal: AbortSignal[] = [];
  const b = crearClienteGmail(CRED, {
    fetch: colgado(conSeñal), esperar: async () => {}, intentos: 2, tiempoMaximo: 5, señal: proceso.signal,
  });
  await falla(b.historyIdActual(), 'red', 'Gmail: red');
  assert.equal(conSeñal.length, 2, 'el tiempo vencido se reintenta');
  for (const s of conSeñal) {
    assert.notEqual(s, proceso.signal);
    assert.equal(s.aborted, true);
    assert.equal((s.reason as Error).name, 'TimeoutError');
  }
  assert.notEqual(conSeñal[0], conSeñal[1], 'cada intento tiene su propio tiempo');
  assert.equal(proceso.signal.aborted, false);
});

test('CA-G18: una señal abortada corta sin reintentar', async () => {
  const yaAbortada = new AbortController();
  yaAbortada.abort();
  const a = armar([token()], { señal: yaAbortada.signal });
  await assert.rejects(a.cliente.historyIdActual(), (e: unknown) => e instanceof Error && e.name === 'AbortError');
  assert.deepEqual(a.esperas, []);
  assert.equal(a.pedidos.length, 0);

  const enFetch = new AbortController();
  const b = armar([() => { enFetch.abort(); throw new DOMException('corte', 'AbortError'); }], { señal: enFetch.signal });
  await assert.rejects(b.cliente.historyIdActual(), (e: unknown) => e instanceof Error && e.name === 'AbortError');
  assert.deepEqual(b.esperas, []);
  assert.equal(b.pedidos.length, 1);

  const misma = new AbortController();
  const c = armar([token(), json(503, {}), json(200, { historyId: '1005' })], { señal: misma.signal });
  assert.equal(await c.cliente.historyIdActual(), '1005');
  assert.equal(c.esperas.length, 1);
  assert.equal(c.esperas[0]?.señal, misma.signal);
  const señalDelFetch = c.pedidos[1]?.señal;
  assert.ok(señalDelFetch !== undefined && !señalDelFetch.aborted);
  misma.abort();
  assert.equal(señalDelFetch.aborted, true);

  const enEspera = new AbortController();
  const g = guion([token(), json(503, {}), json(200, { historyId: '1005' })]);
  const cliente = crearClienteGmail(CRED, {
    fetch: g.fetch,
    azar: () => 0,
    señal: enEspera.signal,
    esperar: async (_ms, señal) => { enEspera.abort(); throw señal?.reason; },
  });
  await assert.rejects(cliente.historyIdActual(), (e: unknown) => e instanceof Error && e.name === 'AbortError');
  assert.equal(g.pedidos.length, 2);
});

test('CA-G19: 401 refresca una vez; invalid_grant da refresh_invalido; cuota diaria, permiso y otros 4xx no se reintentan; 404 según el método', async () => {
  const perfil = () => json(200, { historyId: '1005' });

  const a = armar([token(), json(401, {}), token(), perfil()]);
  assert.equal(await a.cliente.historyIdActual(), '1005');
  assert.equal(a.pedidos.filter((p) => p.url === URL_TOKEN).length, 2);
  assert.deepEqual(a.esperas, []);

  const b = armar([token(), json(401, {}), token(), json(401, {}), perfil()]);
  await falla(b.cliente.historyIdActual(), 'no_autorizado', 'Gmail: no_autorizado (HTTP 401)');
  assert.equal(b.pedidos.length, 4);

  const c = armar([json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), perfil()]);
  await falla(c.cliente.historyIdActual(), 'refresh_invalido');
  assert.deepEqual(c.esperas, []);
  assert.equal(c.pedidos.length, 1);

  const d = armar([json(401, { error: 'invalid_client' }), perfil()]);
  await falla(d.cliente.historyIdActual(), 'no_autorizado', 'Gmail: no_autorizado (HTTP 401)');
  assert.equal(d.pedidos.length, 1);

  const sinAcceso = armar([json(200, { token_type: 'Bearer' }), perfil()]);
  await falla(sinAcceso.cliente.historyIdActual(), 'no_autorizado');

  const e = armar([token(), razon(403, 'dailyLimitExceeded'), perfil()]);
  const diaria = await falla(e.cliente.historyIdActual(), 'cuota_diaria', 'Gmail: cuota_diaria (HTTP 403)');
  assert.equal(diaria.transitorio, true);
  assert.deepEqual(e.esperas, []);
  assert.equal(e.pedidos.length, 2);

  const f = armar([token(), razon(403, 'insufficientPermissions'), perfil()]);
  const permiso = await falla(f.cliente.historyIdActual(), 'permiso', 'Gmail: permiso (HTTP 403)');
  assert.equal(permiso.transitorio, false);
  assert.deepEqual(f.esperas, []);

  for (const estado of [400, 501]) {
    const g = armar([token(), json(estado, {}), perfil()]);
    await falla(g.cliente.historyIdActual(), 'http', `Gmail: http (HTTP ${estado})`);
    assert.deepEqual(g.esperas, [], `HTTP ${estado}`);
    assert.equal(g.pedidos.length, 2);
  }

  const h = armar([token(), json(404, {}), json(404, {}), json(404, {}), json(404, {})]);
  await assert.rejects(h.cliente.historial('1'), HistorialVencido);
  assert.equal(await h.cliente.mensajeRaw('x'), null);
  await falla(h.cliente.historyIdActual(), 'http', 'Gmail: http (HTTP 404)');
  await falla(h.cliente.recientes(500), 'http', 'Gmail: http (HTTP 404)');
  assert.deepEqual(h.esperas, []);

  const noJson = armar([token(), new Response('<html>hola</html>', { status: 200 })]);
  await falla(noJson.cliente.historyIdActual(), 'http', 'Gmail: http (HTTP 200)');

  const sinCampo = armar([token(), json(200, { emailAddress: 'legales@empresa.test' }), json(200, { id: 'x', labelIds: ['INBOX'] })]);
  await falla(sinCampo.cliente.historyIdActual(), 'http', 'Gmail: http (HTTP 200)');
  await falla(sinCampo.cliente.mensajeRaw('x'), 'http', 'Gmail: http (HTTP 200)');
});

test('CA-G20: los mensajes de ErrorGmail son códigos de una lista cerrada sin cuerpo, token ni credenciales', async () => {
  const errores: ErrorGmail[] = [];
  const cuerpoSensible = { error: { message: `${ASUNTO} ${ID} ${SECRETO} ${REFRESH} ${ACCESO}`, errors: [{ reason: 'motivoRaro', message: ASUNTO }] } };

  const red = armar([token(), ...Array.from({ length: 5 }, () => new TypeError(`${ASUNTO} ${ACCESO}`))]);
  errores.push(await falla(red.cliente.historyIdActual(), 'red', 'Gmail: red'));

  const servidor = armar([token(), ...Array.from({ length: 5 }, () => json(500, cuerpoSensible))]);
  errores.push(await falla(servidor.cliente.historyIdActual(), 'cuota_o_servidor', 'Gmail: cuota_o_servidor (HTTP 500)'));

  const refresh = armar([json(400, { error: 'invalid_grant', error_description: `${ASUNTO} ${REFRESH}` })]);
  errores.push(await falla(refresh.cliente.historyIdActual(), 'refresh_invalido',
    'Gmail: refresh_invalido (HTTP 400): volvé a correr npm run autorizar-gmail'));

  const raro = armar([token(), json(409, cuerpoSensible)]);
  errores.push(await falla(raro.cliente.historyIdActual(), 'http', 'Gmail: http (HTTP 409)'));

  const otros = armar([token(), razon(403, 'motivoRaro'), json(401, cuerpoSensible), token(), json(401, cuerpoSensible)]);
  errores.push(await falla(otros.cliente.historyIdActual(), 'permiso'));
  errores.push(await falla(otros.cliente.historyIdActual(), 'no_autorizado'));

  const prohibidas = [ASUNTO, 'Acme', ID, SECRETO, REFRESH, ACCESO, 'motivoRaro', 'googleapis', 'Bearer'];
  for (const e of errores) {
    for (const p of prohibidas) {
      assert.ok(!e.message.includes(p), `message «${e.message}» contiene «${p}»`);
      assert.ok(!(e.stack ?? '').includes(p), `stack de «${e.message}» contiene «${p}»`);
    }
    assert.equal(e.cause, undefined);
    assert.equal(e.name, 'ErrorGmail');
  }

  const codigos: CodigoErrorGmail[] = ['red', 'cuota_o_servidor', 'cuota_diaria', 'no_autorizado', 'refresh_invalido', 'permiso', 'http'];
  assert.deepEqual(codigos.filter((c) => new ErrorGmail(c, null).transitorio), ['red', 'cuota_o_servidor', 'cuota_diaria']);
  assert.equal(new ErrorGmail('permiso', 403).message, 'Gmail: permiso (HTTP 403)');
});

test('CA-P19: cuenta() y watch() arman los pedidos, reusan token y reintentos y dan errores de código cerrado', async () => {
  const TOPIC = 'projects/proyecto-de-prueba/topics/topic-de-prueba';
  const watch = (expiration: unknown = '1797156000000') => json(200, { historyId: '1013', expiration });

  // Con el buzón falso: pedidos exactos y un solo canje de token entre cuenta() y watch().
  const buzon = new BuzonFalso();
  const base = fetchDeBuzon(buzon);
  const vistos: Pedido[] = [];
  const espia: typeof fetch = async (entrada, init) => {
    vistos.push({
      metodo: init?.method ?? 'GET', url: String(entrada), cabeceras: new Headers(init?.headers),
      cuerpo: init?.body === undefined || init.body === null ? '' : String(init.body), señal: init?.signal ?? undefined,
    });
    return base(entrada, init);
  };
  const cliente = crearClienteGmail(CRED, { fetch: espia, esperar: async () => {}, azar: () => 0 });
  assert.equal(await cliente.cuenta(), 'legales@empresa.test');
  assert.deepEqual(await cliente.watch(TOPIC), { expiracion: 1797156000000 });
  assert.deepEqual(buzon.watches, [TOPIC]);
  assert.deepEqual(buzon.llamadas, ['profile']);   // solo el perfil pasa por el buzón; el watch del fetch falso anota en `watches`
  assert.deepEqual(vistos.map((p) => `${p.metodo} ${p.url}`), [
    `POST ${URL_TOKEN}`, `GET ${API}/profile`, `POST ${API}/watch`,
  ]);
  const pedidoWatch = vistos[2]!;
  assert.equal(pedidoWatch.cabeceras.get('content-type'), 'application/json');
  assert.equal(pedidoWatch.cabeceras.get('authorization'), `Bearer ${ACCESO}`);
  assert.deepEqual(JSON.parse(pedidoWatch.cuerpo), { topicName: TOPIC, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' });
  assert.equal(vistos[1]!.cabeceras.get('authorization'), `Bearer ${ACCESO}`);
  assert.equal(vistos[1]!.cuerpo, '');

  // El perfil usa la dirección configurada en el buzón falso.
  buzon.cuentaPropia = 'sofia.paz@empresa.test';
  assert.equal(await cliente.cuenta(), 'sofia.paz@empresa.test');

  // Los métodos propios del buzón falso no escriben en `llamadas`.
  const propio = new BuzonFalso();
  assert.equal(await propio.cuenta(), 'legales@empresa.test');
  assert.deepEqual(await propio.watch(TOPIC), { expiracion: 1797156000000 });
  assert.deepEqual([propio.cuentas, propio.watches, propio.llamadas], [1, [TOPIC], []]);
  propio.falloWatch = () => new ErrorGmail('permiso', 403);
  await falla(propio.watch(TOPIC), 'permiso');

  // Reintentos y token compartidos con el resto del cliente.
  const a = armar([token(), json(503, {}), watch()]);
  assert.deepEqual(await a.cliente.watch(TOPIC), { expiracion: 1797156000000 });
  assert.deepEqual(a.ms(), [1000]);
  assert.deepEqual(a.pedidos.slice(1).map((p) => p.cuerpo), [a.pedidos[1]!.cuerpo, a.pedidos[1]!.cuerpo]);
  assert.equal(JSON.parse(a.pedidos[2]!.cuerpo).topicName, TOPIC);

  const tasa = armar([token(), razon(403, 'rateLimitExceeded'), watch()]);
  assert.equal((await tasa.cliente.watch(TOPIC)).expiracion, 1797156000000);
  assert.deepEqual(tasa.ms(), [1000]);

  const permiso = armar([token(), razon(403, 'insufficientPermissions'), watch()]);
  await falla(permiso.cliente.watch(TOPIC), 'permiso', 'Gmail: permiso (HTTP 403)');
  assert.deepEqual(permiso.esperas, []);
  assert.equal(permiso.pedidos.length, 2);

  const renueva = armar([token(), json(401, {}), token(), watch()]);
  assert.equal((await renueva.cliente.watch(TOPIC)).expiracion, 1797156000000);
  assert.equal(renueva.pedidos.filter((p) => p.url === URL_TOKEN).length, 2);

  const dosVeces = armar([token(), json(401, {}), token(), json(401, {})]);
  await falla(dosVeces.cliente.watch(TOPIC), 'no_autorizado', 'Gmail: no_autorizado (HTTP 401)');

  const malo = armar([token(), json(400, { error: { message: `${ASUNTO} ${TOPIC}` } })]);
  const e400 = await falla(malo.cliente.watch(TOPIC), 'http', 'Gmail: http (HTTP 400)');
  assert.ok(!e400.message.includes(ASUNTO) && !e400.message.includes(TOPIC));
  assert.ok(!String(e400.stack).includes(ASUNTO));

  await falla(armar([token(), json(404, {})]).cliente.watch(TOPIC), 'http', 'Gmail: http (HTTP 404)');
  await falla(armar([token(), json(404, {})]).cliente.cuenta(), 'http', 'Gmail: http (HTTP 404)');

  // Respuestas 2xx sin lo que se necesita.
  for (const cuerpo of [{ historyId: '1013' }, { expiration: 'x' }, { expiration: '' }, { expiration: '12ab' }, { expiration: 0 }, { expiration: 1.5 }, { expiration: null }]) {
    await falla(armar([token(), json(200, cuerpo)]).cliente.watch(TOPIC), 'http', 'Gmail: http (HTTP 200)');
  }
  await falla(armar([token(), new Response('<html>hola</html>', { status: 200 })]).cliente.watch(TOPIC), 'http', 'Gmail: http (HTTP 200)');
  assert.deepEqual(await armar([token(), watch(1797156000000)]).cliente.watch(TOPIC), { expiracion: 1797156000000 });
  await falla(armar([token(), json(200, { historyId: '1' })]).cliente.cuenta(), 'http', 'Gmail: http (HTTP 200)');
  await falla(armar([token(), json(200, { emailAddress: '' })]).cliente.cuenta(), 'http', 'Gmail: http (HTTP 200)');
});
