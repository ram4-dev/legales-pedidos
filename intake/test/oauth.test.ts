import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect } from 'node:net';
import { autorizar, AutorizacionFallida, SCOPE, SCOPE_PUBSUB, SCOPES_AVISOS } from '../src/fuentes/oauth.ts';
import type { CodigoAutorizacion } from '../src/fuentes/oauth.ts';
import { fetchGoogle, navegador } from './buzon-falso.ts';
import type { Pagina, RespuestaGoogle as Respuesta } from './buzon-falso.ts';

const PAGINA = 'La autorización terminó. Podés cerrar esta ventana y volver a la terminal.';
const CLIENTE = { clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', cuenta: 'legales@empresa.test' };

test('CA-G1: la URL lleva PKCE S256, state, login_hint, scope gmail.readonly y redirect a 127.0.0.1, y se ignoran pedidos sin parámetros', async () => {
  const google = fetchGoogle();
  let url = '';
  let favicon = 0;
  let pagina: Promise<Pagina> = Promise.resolve({ estado: 0, texto: '' });
  const refresh = await autorizar({
    ...CLIENTE, fetch: google, espera: 2000,
    mostrarUrl: (u) => {
      url = u;
      pagina = (async () => {
        const r = await fetch(`${new URL(u).searchParams.get('redirect_uri')}/favicon.ico`);
        await r.text();
        favicon = r.status;
        return navegador(u);
      })();
    },
  });
  assert.equal(refresh, 'refresh-de-prueba-no-real');
  assert.equal(favicon, 404, 'un pedido sin parámetros recibe 404 y no corta la espera');
  assert.equal((await pagina).estado, 200);

  const u = new URL(url);
  assert.equal(u.protocol, 'https:');
  assert.equal(u.host, 'accounts.google.com');
  assert.equal(u.pathname, '/o/oauth2/v2/auth');
  const q = u.searchParams;
  assert.equal(q.get('client_id'), 'id-cliente-de-prueba');
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('scope'), SCOPE);
  assert.equal(SCOPE, 'https://www.googleapis.com/auth/gmail.readonly');
  assert.equal(q.get('login_hint'), 'legales@empresa.test');
  assert.match(q.get('redirect_uri') ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.ok((q.get('state') ?? '').length >= 16);

  const canje = google.pedidos.find((p) => p.metodo === 'POST');
  const verifier = canje?.cuerpo?.get('code_verifier') ?? '';
  assert.equal(verifier.length, 64);
  assert.equal(q.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
});

// Intenta abrir una conexión TCP local y la cierra enseguida. 127.0.0.2 es loopback en Linux: no sale a la red.
function conecta(host: string, port: number): Promise<boolean> {
  return new Promise((ok) => {
    const s = connect({ host, port });
    s.once('connect', () => { s.destroy(); ok(true); });
    s.once('error', () => ok(false));
  });
}

test('CA-G1: el servidor de loopback escucha solo en 127.0.0.1', { skip: process.platform !== 'linux' && '127.0.0.2 solo es loopback garantizado en Linux' }, async () => {
  let otra: Promise<boolean> = Promise.resolve(true);
  let pagina: Promise<Pagina> = Promise.resolve({ estado: 0, texto: '' });
  await autorizar({
    ...CLIENTE, fetch: fetchGoogle(), espera: 2000,
    mostrarUrl: (u) => {
      const port = Number(new URL(new URL(u).searchParams.get('redirect_uri') ?? '').port);
      otra = conecta('127.0.0.2', port);
      pagina = otra.then(() => navegador(u));
    },
  });
  assert.equal((await pagina).estado, 200, 'por 127.0.0.1 sí responde');
  assert.equal(await otra, false, 'por otra dirección local no acepta conexiones');
});

test('CA-G2: con consentimiento, scope y cuenta correctos devuelve el refresh token y la página no repite parámetros', async () => {
  const google = fetchGoogle();
  let url = '';
  let pagina: Promise<Pagina> = Promise.resolve({ estado: 0, texto: '' });
  const refresh = await autorizar({ ...CLIENTE, fetch: google, espera: 2000, mostrarUrl: (u) => { url = u; pagina = navegador(u); } });
  assert.equal(refresh, 'refresh-de-prueba-no-real');

  const q = new URL(url).searchParams;
  assert.deepEqual(google.pedidos.map((p) => `${p.metodo} ${p.url}`), [
    'POST https://oauth2.googleapis.com/token',
    'GET https://gmail.googleapis.com/gmail/v1/users/me/profile',
  ]);
  const [canje, perfil] = google.pedidos;
  assert.equal(canje?.cuerpo?.get('code'), 'codigo-de-prueba');
  assert.equal(canje?.cuerpo?.get('grant_type'), 'authorization_code');
  assert.equal(canje?.cuerpo?.get('redirect_uri'), q.get('redirect_uri'));
  assert.equal(canje?.cuerpo?.get('client_id'), 'id-cliente-de-prueba');
  assert.equal(canje?.cuerpo?.get('client_secret'), 'secreto-de-prueba-no-real');
  assert.equal(perfil?.autorizacion, 'Bearer acceso-de-prueba-no-real');

  const { estado, texto } = await pagina;
  assert.equal(estado, 200);
  assert.equal(texto, PAGINA);
  assert.ok(!texto.includes('codigo-de-prueba'));
  assert.ok(!texto.includes(q.get('state') ?? '-'));
});

test('CA-G3: state distinto, rechazo, error de canje, sin refresh token, scope extra, cuenta distinta o tiempo agotado lanzan AutorizacionFallida', async () => {
  const casos: { codigo: CodigoAutorizacion; volver?: (p: URLSearchParams) => void; canje?: Respuesta; perfil?: Respuesta; sinGoogle?: boolean }[] = [
    { codigo: 'state_distinto', volver: (p) => p.set('state', 'otro-state'), sinGoogle: true },
    { codigo: 'consentimiento_rechazado', volver: (p) => { p.delete('code'); p.set('error', 'access_denied'); }, sinGoogle: true },
    { codigo: 'error_de_google', volver: (p) => { p.delete('code'); p.set('error', 'server_error'); }, sinGoogle: true },
    { codigo: 'sin_codigo', volver: (p) => p.delete('code'), sinGoogle: true },
    { codigo: 'canje_rechazado', canje: { estado: 400, cuerpo: { error: 'invalid_grant' } } },
    { codigo: 'red', canje: 'red' },
    { codigo: 'sin_refresh_token', canje: { cuerpo: { access_token: 'acceso-de-prueba-no-real', scope: SCOPE, token_type: 'Bearer' } } },
    {
      codigo: 'scope_distinto',
      canje: { cuerpo: { access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', scope: `${SCOPE} https://www.googleapis.com/auth/gmail.send`, token_type: 'Bearer' } },
    },
    { codigo: 'perfil_fallido', perfil: { estado: 500, cuerpo: { error: { code: 500 } } } },
    { codigo: 'cuenta_distinta', perfil: { cuerpo: { emailAddress: 'sofia.paz@empresa.test', historyId: '1' } } },
  ];
  for (const c of casos) {
    const google = fetchGoogle({ ...(c.canje === undefined ? {} : { canje: c.canje }), ...(c.perfil === undefined ? {} : { perfil: c.perfil }) });
    let pagina: Promise<Pagina> = Promise.resolve({ estado: 0, texto: '' });
    await assert.rejects(
      autorizar({ ...CLIENTE, fetch: google, espera: 2000, mostrarUrl: (u) => { pagina = navegador(u, c.volver); } }),
      (e: unknown) => {
        assert.ok(e instanceof AutorizacionFallida, c.codigo);
        assert.equal(e.codigo, c.codigo);
        assert.equal(e.message, `Autorización fallida: ${c.codigo}`);
        assert.ok(!String(e.stack).includes('sofia.paz'), 'el mensaje no muestra la cuenta autorizada');
        return true;
      },
      c.codigo,
    );
    assert.equal((await pagina).texto, PAGINA, c.codigo);
    if (c.sinGoogle === true) assert.equal(google.pedidos.length, 0, `${c.codigo}: no se llama al endpoint de token`);
  }

  const google = fetchGoogle();
  const inicio = Date.now();
  await assert.rejects(
    autorizar({ ...CLIENTE, fetch: google, espera: 100, mostrarUrl: () => {} }),
    (e: unknown) => e instanceof AutorizacionFallida && e.codigo === 'tiempo_agotado' && e.message === 'Autorización fallida: tiempo_agotado',
  );
  assert.ok(Date.now() - inicio < 1500);
  assert.equal(google.pedidos.length, 0);
});

const TOKEN_PRUEBA = { access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', token_type: 'Bearer' };

test('CA-P15: autorizar con los scopes de avisos pide gmail.readonly y pubsub en la URL y acepta exactamente ese conjunto, en cualquier orden', async () => {
  assert.equal(SCOPE_PUBSUB, 'https://www.googleapis.com/auth/pubsub');
  assert.deepEqual([...SCOPES_AVISOS], [SCOPE, SCOPE_PUBSUB]);
  for (const otorgado of [`${SCOPE_PUBSUB} ${SCOPE}`, `${SCOPE} ${SCOPE_PUBSUB}`, `${SCOPE_PUBSUB} ${SCOPE} ${SCOPE_PUBSUB}`]) {
    const google = fetchGoogle({ canje: { cuerpo: { ...TOKEN_PRUEBA, scope: otorgado } } });
    let url = '';
    const refresh = await autorizar({
      ...CLIENTE, scopes: SCOPES_AVISOS, fetch: google, espera: 2000,
      mostrarUrl: (u) => { url = u; void navegador(u); },
    });
    assert.equal(refresh, 'refresh-de-prueba-no-real', otorgado);
    assert.equal(new URL(url).searchParams.get('scope'), `${SCOPE} ${SCOPE_PUBSUB}`, otorgado);
  }
});

test('CA-P15: con los scopes de avisos, un acceso sin pubsub, con un scope de más, solo gmail o sin scope da scope_distinto; sin scopes sigue exigiendo solo gmail.readonly', async () => {
  const otro = 'https://www.googleapis.com/auth/gmail.send';
  const casos: { nombre: string; scopes?: readonly string[]; scope?: string }[] = [
    { nombre: 'solo gmail', scopes: SCOPES_AVISOS, scope: SCOPE },
    { nombre: 'solo pubsub', scopes: SCOPES_AVISOS, scope: SCOPE_PUBSUB },
    { nombre: 'uno de más', scopes: SCOPES_AVISOS, scope: `${SCOPE} ${SCOPE_PUBSUB} ${otro}` },
    { nombre: 'sin scope', scopes: SCOPES_AVISOS },
    { nombre: 'por defecto con pubsub de más', scope: `${SCOPE} ${SCOPE_PUBSUB}` },
  ];
  for (const c of casos) {
    const google = fetchGoogle({ canje: { cuerpo: { ...TOKEN_PRUEBA, ...(c.scope === undefined ? {} : { scope: c.scope }) } } });
    let url = '';
    await assert.rejects(
      autorizar({
        ...CLIENTE, ...(c.scopes === undefined ? {} : { scopes: c.scopes }), fetch: google, espera: 2000,
        mostrarUrl: (u) => { url = u; void navegador(u); },
      }),
      (e: unknown) => {
        assert.ok(e instanceof AutorizacionFallida, c.nombre);
        assert.equal(e.codigo, 'scope_distinto', c.nombre);
        assert.equal(e.message, 'Autorización fallida: scope_distinto', c.nombre);
        return true;
      },
      c.nombre,
    );
    assert.deepEqual(google.pedidos.map((p) => p.metodo), ['POST'], `${c.nombre}: no se pide el perfil`);
    assert.equal(new URL(url).searchParams.get('scope'), c.scopes === undefined ? SCOPE : `${SCOPE} ${SCOPE_PUBSUB}`, c.nombre);
  }
});
