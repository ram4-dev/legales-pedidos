import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { autorizar, AutorizacionFallida, SCOPE } from '../src/fuentes/oauth.ts';
import type { CodigoAutorizacion } from '../src/fuentes/oauth.ts';

const PAGINA = 'La autorización terminó. Podés cerrar esta ventana y volver a la terminal.';
const CLIENTE = { clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', cuenta: 'legales@empresa.test' };

interface Pagina { estado: number; texto: string }

// «Navegador» del test: vuelve al loopback con el state de la URL y code=codigo-de-prueba, salvo lo que cambie el caso.
// Es el único fetch real de estos tests y solo va a 127.0.0.1. No rechaza nunca: un fallo da estado 0.
async function navegador(url: string, cambiar: (p: URLSearchParams) => void = () => {}): Promise<Pagina> {
  const u = new URL(url);
  const p = new URLSearchParams({ state: u.searchParams.get('state') ?? '', code: 'codigo-de-prueba' });
  cambiar(p);
  try {
    const r = await fetch(`${u.searchParams.get('redirect_uri')}/?${p}`);
    return { estado: r.status, texto: await r.text() };
  } catch {
    return { estado: 0, texto: '' };
  }
}

interface Pedido { url: string; metodo: string; cuerpo: URLSearchParams | null; autorizacion: string | null }
type Respuesta = { estado?: number; cuerpo?: unknown } | 'red';

// Google falso para el canje de token y el perfil. Anota cada pedido en `pedidos`.
function fetchGoogle(o: { canje?: Respuesta; perfil?: Respuesta } = {}): typeof fetch & { pedidos: Pedido[] } {
  const pedidos: Pedido[] = [];
  const responder = (r: Respuesta, cuerpo: unknown): Response => {
    if (r === 'red') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(r.cuerpo ?? cuerpo), { status: r.estado ?? 200, headers: { 'content-type': 'application/json' } });
  };
  const falso = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    const metodo = init?.method ?? 'GET';
    const autorizacion = new Headers(init?.headers).get('authorization');
    pedidos.push({ url, metodo, cuerpo: init?.body === undefined ? null : new URLSearchParams(String(init.body)), autorizacion });
    if (metodo === 'POST' && url === 'https://oauth2.googleapis.com/token') {
      return responder(o.canje ?? {}, {
        access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', scope: SCOPE, token_type: 'Bearer',
      });
    }
    if (metodo === 'GET' && url === 'https://gmail.googleapis.com/gmail/v1/users/me/profile') {
      return responder(o.perfil ?? {}, { emailAddress: 'Legales@Empresa.test', historyId: '1' });
    }
    throw new Error('URL no prevista');
  };
  return Object.assign(falso as typeof fetch, { pedidos });
}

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
