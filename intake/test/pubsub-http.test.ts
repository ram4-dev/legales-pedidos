import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVerify } from 'node:crypto';
import { crearSuscriptor, ErrorPubSub } from '../src/fuentes/pubsub-http.ts';
import type { CodigoErrorPubSub, DependenciasPubSub } from '../src/fuentes/pubsub-http.ts';
import type { ConfigAvisos } from '../src/fuentes/gmail-avisos.ts';
import { cuentaDePrueba, EMAIL_SERVICIO } from './cuenta-de-servicio.ts';
import { CONFIG_PRUEBA, fetchDePubSub, relojFalso, SuscriptorFalso } from './suscriptor-falso.ts';
import type { PedidoPubSub } from './suscriptor-falso.ts';

const CONFIG: ConfigAvisos = { ...CONFIG_PRUEBA, credenciales: '/srv/intake/pubsub.json' };
const ACCESO = 'acceso-pubsub-de-prueba-no-real';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://pubsub.googleapis.com/v1/projects/proyecto-de-prueba/subscriptions/suscripcion-de-prueba';
const SIN_SEÑAL = new AbortController().signal;

const json = (estado: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } });
const tokenOk = () => json(200, { access_token: ACCESO, expires_in: 3599, token_type: 'Bearer' });

function armar(deps: DependenciasPubSub = {}, config: ConfigAvisos = CONFIG) {
  const sus = new SuscriptorFalso();
  const reloj = relojFalso();
  const fallas = { token: [] as (Response | Error)[], pull: [] as (Response | Error)[], ack: [] as (Response | Error)[] };
  const fetch = fetchDePubSub(sus, { fallas });
  const cliente = crearSuscriptor(config, cuentaDePrueba().cuenta, { fetch, ahora: reloj.ahora, ...deps });
  return { sus, reloj, fallas, fetch, cliente };
}

const pedidosDeToken = (f: { pedidos: PedidoPubSub[] }) => f.pedidos.filter((p) => p.url === URL_TOKEN);

test('CA-P17: pull y ack arman los pedidos REST, escapan los nombres y reusan el token hasta 60 s antes de vencer', async () => {
  const { sus, reloj, fetch, cliente } = armar();
  const a = sus.publicar({ historyId: '1001' });
  const b = sus.publicar({ historyId: 1002 });
  const mensajes = await cliente.pull(100, SIN_SEÑAL);
  assert.deepEqual(mensajes.map((m) => m.ackId), [a, b]);
  await cliente.ack([a, b]);
  assert.equal(fetch.pedidos.length, 3);   // un solo pedido de token para pull y ack
  const [token, pull, ack] = fetch.pedidos;
  assert.equal(token?.metodo, 'POST');
  assert.equal(token?.url, URL_TOKEN);
  assert.equal((token?.cuerpo as URLSearchParams).get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.equal(pull?.metodo, 'POST');
  assert.equal(pull?.url, `${API}:pull`);
  assert.equal(JSON.stringify(pull?.cuerpo), JSON.stringify({ maxMessages: 100 }));
  assert.equal(pull?.autorizacion, `Bearer ${ACCESO}`);
  assert.equal(ack?.url, `${API}:acknowledge`);
  assert.equal(JSON.stringify(ack?.cuerpo), JSON.stringify({ ackIds: [a, b] }));
  assert.equal(ack?.autorizacion, `Bearer ${ACCESO}`);
  assert.deepEqual(sus.acks, [[a, b]]);

  // expires_in 3599 s menos 60 s de margen: a los 3538 s se reusa, a los 3540 s se pide otro.
  reloj.avanzar(3538_000);
  await cliente.pull(100, SIN_SEÑAL);
  assert.equal(pedidosDeToken(fetch).length, 1);
  reloj.avanzar(2_000);
  await cliente.pull(100, SIN_SEÑAL);
  assert.equal(pedidosDeToken(fetch).length, 2);

  // Los nombres van escapados.
  const urls: string[] = [];
  const falso = (async (entrada: string | URL | Request) => {
    const url = String(entrada);
    urls.push(url);
    return url === URL_TOKEN ? tokenOk() : json(200, {});
  }) as typeof fetch;
  const raro = crearSuscriptor({ ...CONFIG, proyecto: 'a/b?c', suscripcion: 'a b' }, cuentaDePrueba().cuenta, { fetch: falso, ahora: reloj.ahora });
  await raro.pull(5, SIN_SEÑAL);
  await raro.ack(['x']);
  assert.deepEqual(urls.slice(1), [
    'https://pubsub.googleapis.com/v1/projects/a%2Fb%3Fc/subscriptions/a%20b:pull',
    'https://pubsub.googleapis.com/v1/projects/a%2Fb%3Fc/subscriptions/a%20b:acknowledge',
  ]);
});

test('CA-P17: el token se pide con un JWT RS256 firmado con la clave de la cuenta de servicio', async () => {
  const { reloj, fetch, cliente } = armar();
  await cliente.pull(100, SIN_SEÑAL);
  const pedidos = pedidosDeToken(fetch);
  assert.equal(pedidos.length, 1);
  const assertion = (pedidos[0]?.cuerpo as URLSearchParams).get('assertion') ?? '';
  const partes = assertion.split('.');
  assert.equal(partes.length, 3);
  const [cabecera = '', claims = '', firma = ''] = partes;
  const leer = (p: string) => JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as Record<string, unknown>;
  assert.equal(JSON.stringify(leer(cabecera)), JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const c = leer(claims);
  assert.equal(c['iss'], EMAIL_SERVICIO);
  assert.equal(c['scope'], 'https://www.googleapis.com/auth/pubsub');
  assert.equal(c['aud'], 'https://oauth2.googleapis.com/token');
  assert.equal(c['iat'], Math.floor(reloj.ahora() / 1000));
  assert.equal((c['exp'] as number) - (c['iat'] as number), 3600);
  const valida = createVerify('RSA-SHA256').update(`${cabecera}.${claims}`).verify(cuentaDePrueba().publica, Buffer.from(firma, 'base64url'));
  assert.equal(valida, true);
  // El token_uri del archivo no se usa: todo pedido de token va al endpoint de Google.
  assert.notEqual(cuentaDePrueba().json['token_uri'], URL_TOKEN);
  assert.ok(fetch.pedidos.every((p) => p.url === URL_TOKEN || p.url.startsWith('https://pubsub.googleapis.com/')));
});

test('CA-P17: pull devuelve [] con {} y solo ackId y data; ack sin ids no hace pedidos', async () => {
  const cuerpos: unknown[] = [
    {},
    { receivedMessages: [
      { ackId: 'ack-de-prueba-1', message: { data: 'ZGF0b3M=', messageId: 'id-mensaje-de-prueba', publishTime: '2026-12-06T10:00:00Z', attributes: { a: 'b' } }, deliveryAttempt: 2 },
      { message: { data: 'sin-ackid' } },
      { ackId: 'ack-de-prueba-2', message: { messageId: 'id-mensaje-de-prueba' } },
    ] },
  ];
  const pedidos: string[] = [];
  const falso = (async (entrada: string | URL | Request) => {
    const url = String(entrada);
    pedidos.push(url);
    return url === URL_TOKEN ? tokenOk() : json(200, cuerpos.shift());
  }) as typeof fetch;
  const cliente = crearSuscriptor(CONFIG, cuentaDePrueba().cuenta, { fetch: falso });
  assert.equal(JSON.stringify(await cliente.pull(100, SIN_SEÑAL)), '[]');
  assert.equal(
    JSON.stringify(await cliente.pull(100, SIN_SEÑAL)),
    JSON.stringify([{ ackId: 'ack-de-prueba-1', data: 'ZGF0b3M=' }, { ackId: 'ack-de-prueba-2', data: '' }]),
  );
  const antes = pedidos.length;
  await cliente.ack([]);
  assert.equal(pedidos.length, antes);
  const nuevo = armar();
  await nuevo.cliente.ack([]);
  assert.equal(nuevo.fetch.pedidos.length, 0);
});

test('CA-P17: un 401 renueva el token una vez', async () => {
  const uno = armar();
  const id = uno.sus.publicar({ historyId: '1001' });
  uno.fallas.pull.push(json(401, { error: { message: 'token vencido' } }));
  const mensajes = await uno.cliente.pull(100, SIN_SEÑAL);
  assert.deepEqual(mensajes.map((m) => m.ackId), [id]);
  assert.equal(pedidosDeToken(uno.fetch).length, 2);

  const dos = armar();
  dos.fallas.pull.push(json(401, {}), json(401, {}));
  await assert.rejects(dos.cliente.pull(100, SIN_SEÑAL), (e: unknown) => {
    assert.ok(e instanceof ErrorPubSub);
    assert.equal(e.codigo, 'no_autorizado');
    assert.equal(e.message, 'Pub/Sub: no_autorizado (HTTP 401)');
    assert.equal(e.transitorio, false);
    return true;
  });
  assert.equal(pedidosDeToken(dos.fetch).length, 2);
});

const SENSIBLES = [
  'sofia.paz@empresa.test', 'Asunto: NDA con Acme Logística S.A.', ACCESO, 'proyecto-de-prueba', 'suscripcion-de-prueba', 'motivoRaro',
];
const cuerpoSensible = () => JSON.stringify({
  error: { code: 500, message: `sofia.paz@empresa.test ${SENSIBLES[1]} ${ACCESO} projects/proyecto-de-prueba`, errors: [{ reason: 'motivoRaro' }] },
});
const respuesta = (estado: number) => new Response(cuerpoSensible(), { status: estado, headers: { 'content-type': 'application/json' } });

test('CA-P18: los errores son códigos de una lista cerrada sin cuerpo, token, clave ni nombres de recursos', async () => {
  const pem = String(cuentaDePrueba().json['private_key']).split('\n')[1]?.slice(0, 40) ?? '';
  assert.equal(pem.length, 40);
  interface Caso { donde: 'pull' | 'ack' | 'token'; falla: () => Response | Error; codigo: CodigoErrorPubSub; estado: number | null; transitorio: boolean }
  const casos: Caso[] = [
    { donde: 'pull', falla: () => new TypeError('fetch failed'), codigo: 'red', estado: null, transitorio: true },
    { donde: 'ack', falla: () => new TypeError('fetch failed'), codigo: 'red', estado: null, transitorio: true },
    { donde: 'token', falla: () => new TypeError('fetch failed'), codigo: 'red', estado: null, transitorio: true },
    ...[429, 500, 502, 503, 504].flatMap((s): Caso[] => [
      { donde: 'pull', falla: () => respuesta(s), codigo: 'cuota_o_servidor', estado: s, transitorio: true },
      { donde: 'ack', falla: () => respuesta(s), codigo: 'cuota_o_servidor', estado: s, transitorio: true },
    ]),
    { donde: 'pull', falla: () => respuesta(403), codigo: 'permiso', estado: 403, transitorio: false },
    { donde: 'ack', falla: () => respuesta(403), codigo: 'permiso', estado: 403, transitorio: false },
    { donde: 'pull', falla: () => respuesta(404), codigo: 'no_existe', estado: 404, transitorio: false },
    { donde: 'ack', falla: () => respuesta(404), codigo: 'no_existe', estado: 404, transitorio: false },
    { donde: 'pull', falla: () => respuesta(409), codigo: 'http', estado: 409, transitorio: false },
    { donde: 'pull', falla: () => new Response(`no es json ${SENSIBLES[0]}`, { status: 200 }), codigo: 'http', estado: 200, transitorio: false },
    { donde: 'token', falla: () => respuesta(400), codigo: 'credencial_invalida', estado: 400, transitorio: false },
    { donde: 'token', falla: () => respuesta(401), codigo: 'credencial_invalida', estado: 401, transitorio: false },
    { donde: 'token', falla: () => respuesta(403), codigo: 'no_autorizado', estado: 403, transitorio: false },
    { donde: 'token', falla: () => json(200, { token_type: 'Bearer' }), codigo: 'no_autorizado', estado: 200, transitorio: false },
    { donde: 'token', falla: () => respuesta(429), codigo: 'cuota_o_servidor', estado: 429, transitorio: true },
    { donde: 'token', falla: () => respuesta(503), codigo: 'cuota_o_servidor', estado: 503, transitorio: true },
  ];
  for (const caso of casos) {
    const { sus, fallas, cliente } = armar();
    sus.publicar({ historyId: '1001' });
    fallas[caso.donde].push(caso.falla());
    const esperado = `Pub/Sub: ${caso.codigo}` + (caso.estado === null ? '' : ` (HTTP ${caso.estado})`);
    const accion = caso.donde === 'ack' ? cliente.ack(['ack-de-prueba-1']) : cliente.pull(100, SIN_SEÑAL);
    await assert.rejects(accion, (e: unknown) => {
      assert.ok(e instanceof ErrorPubSub, `se esperaba ErrorPubSub y llegó ${String(e)}`);
      assert.equal(e.message, esperado);
      assert.equal(e.codigo, caso.codigo);
      assert.equal(e.estado, caso.estado);
      assert.equal(e.transitorio, caso.transitorio);
      assert.equal(e.cause, undefined);
      for (const s of [...SENSIBLES, pem, 'oauth2.googleapis.com', 'pubsub.googleapis.com']) {
        assert.ok(!e.message.includes(s) && !(e.stack ?? '').includes(s), `el error muestra ${s}`);
      }
      return true;
    }, esperado);
  }
});

test('CA-P18: una señal abortada relanza su motivo y no es error de red', async () => {
  const motivo = async (hacer: () => Promise<unknown>): Promise<unknown> => {
    try {
      await hacer();
    } catch (e) {
      return e;
    }
    throw new Error('no falló');
  };

  const abortada = AbortSignal.abort();
  const a = armar();
  assert.equal(await motivo(() => a.cliente.pull(100, abortada)), abortada.reason);
  assert.equal((abortada.reason as Error).name, 'AbortError');

  const vencida = AbortSignal.abort(new DOMException('tiempo', 'TimeoutError'));
  const b = armar();
  const e = await motivo(() => b.cliente.pull(100, vencida));
  assert.equal(e, vencida.reason);
  assert.equal((e as Error).name, 'TimeoutError');

  const proceso = new AbortController();
  proceso.abort(new DOMException('corte', 'AbortError'));
  const c = armar({ señal: proceso.signal });
  assert.equal(await motivo(() => c.cliente.pull(100, SIN_SEÑAL)), proceso.signal.reason);

  const d = armar();
  d.fallas.pull.push(new TypeError('fetch failed'));
  const sinCorte = await motivo(() => d.cliente.pull(100, SIN_SEÑAL));
  assert.ok(sinCorte instanceof ErrorPubSub);
  assert.equal(sinCorte.message, 'Pub/Sub: red');

  // El tiempo máximo del pedido vence: es un error de red y no corta el proceso.
  const enProceso = new AbortController();
  const colgado = (async (entrada: string | URL | Request, init?: RequestInit) => {
    if (String(entrada) === URL_TOKEN) return tokenOk();
    const señal = init?.signal as AbortSignal;
    return new Promise<Response>((_resuelve, rechaza) => {
      señal.addEventListener('abort', () => { rechaza(señal.reason); }, { once: true });
    });
  }) as typeof fetch;
  const lento = crearSuscriptor(CONFIG, cuentaDePrueba().cuenta, { fetch: colgado, señal: enProceso.signal, tiempoMaximo: 20 });
  const porTiempo = await motivo(() => lento.pull(100, SIN_SEÑAL));
  assert.ok(porTiempo instanceof ErrorPubSub);
  assert.equal(porTiempo.message, 'Pub/Sub: red');
  assert.equal(enProceso.signal.aborted, false);
});

// Una respuesta 2xx cuyo cuerpo se corta a mitad de lectura.
const cuerpoCortado = (): Response => {
  const cuerpo = new ReadableStream<Uint8Array>({
    start(control) {
      control.enqueue(new TextEncoder().encode('{"receivedMessages":['));
      control.error(new TypeError('terminated'));
    },
  });
  return new Response(cuerpo, { status: 200, headers: { 'content-type': 'application/json' } });
};

test('CA-P18: un corte de red a mitad del cuerpo de un 2xx es un error de red transitorio en token, pull y ack', async () => {
  const intentar = async (hacer: () => Promise<unknown>): Promise<unknown> => {
    try {
      await hacer();
    } catch (e) {
      return e;
    }
    throw new Error('no falló');
  };
  const esRed = (e: unknown) => {
    assert.ok(e instanceof ErrorPubSub);
    assert.equal(e.message, 'Pub/Sub: red');
    assert.equal(e.transitorio, true);
  };

  const t = armar();
  t.fallas.token.push(cuerpoCortado());
  esRed(await intentar(() => t.cliente.pull(100, SIN_SEÑAL)));

  const p = armar();
  p.fallas.pull.push(cuerpoCortado());
  esRed(await intentar(() => p.cliente.pull(100, SIN_SEÑAL)));

  const a = armar();
  a.fallas.ack.push(cuerpoCortado());
  esRed(await intentar(() => a.cliente.ack(['ack-de-prueba-1'])));

  // Un 2xx cuyo cuerpo no es JSON sigue siendo un error http, no transitorio.
  const j = armar();
  j.fallas.pull.push(new Response('<html>', { status: 200 }));
  const noJson = await intentar(() => j.cliente.pull(100, SIN_SEÑAL));
  assert.ok(noJson instanceof ErrorPubSub);
  assert.equal(noJson.message, 'Pub/Sub: http (HTTP 200)');
  assert.equal(noJson.transitorio, false);

  // La señal de la llamada o del proceso que corta el cuerpo se relanza tal cual.
  const llamada = new AbortController();
  const motivoLlamada = new DOMException('corte', 'AbortError');
  const l = armar();
  const señalAlLeer = (): Response => new Response(new ReadableStream<Uint8Array>({
    start(control) { llamada.abort(motivoLlamada); control.error(new TypeError('terminated')); },
  }), { status: 200 });
  l.fallas.pull.push(señalAlLeer());
  assert.equal(await intentar(() => l.cliente.pull(100, llamada.signal)), motivoLlamada);

  // Lo mismo si el corte ocurre al leer el cuerpo del token.
  const llamadaToken = new AbortController();
  const motivoToken = new DOMException('corte', 'AbortError');
  const k = armar();
  k.fallas.token.push(new Response(new ReadableStream<Uint8Array>({
    start(control) { llamadaToken.abort(motivoToken); control.error(new TypeError('terminated')); },
  }), { status: 200 }));
  assert.equal(await intentar(() => k.cliente.pull(100, llamadaToken.signal)), motivoToken);

  const proceso = new AbortController();
  const motivoProceso = new DOMException('cierre', 'AbortError');
  const q = armar({ señal: proceso.signal });
  q.fallas.ack.push(new Response(new ReadableStream<Uint8Array>({
    start(control) { proceso.abort(motivoProceso); control.error(new TypeError('terminated')); },
  }), { status: 200 }));
  assert.equal(await intentar(() => q.cliente.ack(['ack-de-prueba-1'])), motivoProceso);
});

test('CA-P18: si el tiempo máximo vence mientras se lee el cuerpo de un 2xx es un error de red y no corta el proceso', async () => {
  const enProceso = new AbortController();
  const colgado = (async (entrada: string | URL | Request, init?: RequestInit) => {
    if (String(entrada) === URL_TOKEN) return tokenOk();
    const señal = init?.signal as AbortSignal;
    const cuerpo = new ReadableStream<Uint8Array>({
      start(control) {
        control.enqueue(new TextEncoder().encode('{"receivedMessages":['));
        señal.addEventListener('abort', () => { control.error(señal.reason); }, { once: true });
      },
    });
    return new Response(cuerpo, { status: 200 });
  }) as typeof fetch;
  const lento = crearSuscriptor(CONFIG, cuentaDePrueba().cuenta, { fetch: colgado, señal: enProceso.signal, tiempoMaximo: 20 });
  await assert.rejects(lento.pull(100, SIN_SEÑAL), (e: unknown) => {
    assert.ok(e instanceof ErrorPubSub);
    assert.equal(e.message, 'Pub/Sub: red');
    return true;
  });
  assert.equal(enProceso.signal.aborted, false);
});
