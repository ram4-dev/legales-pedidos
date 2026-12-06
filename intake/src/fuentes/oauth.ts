import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const SCOPE_PUBSUB = 'https://www.googleapis.com/auth/pubsub';
export const SCOPES_AVISOS: readonly string[] = [SCOPE, SCOPE_PUBSUB];
export const ESPERA_MS = 300_000;
export type CodigoAutorizacion =
  | 'tiempo_agotado' | 'state_distinto' | 'consentimiento_rechazado' | 'error_de_google' | 'sin_codigo'
  | 'red' | 'canje_rechazado' | 'sin_refresh_token' | 'scope_distinto' | 'perfil_fallido' | 'cuenta_distinta';

// El mensaje es solo el código: nunca el code, el state, tokens ni la cuenta autorizada.
export class AutorizacionFallida extends Error {
  override name = 'AutorizacionFallida';
  codigo: CodigoAutorizacion;
  constructor(codigo: CodigoAutorizacion) {
    super(`Autorización fallida: ${codigo}`);
    this.codigo = codigo;
  }
}

const AUTORIZAR = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const PERFIL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const PAGINA = 'La autorización terminó. Podés cerrar esta ventana y volver a la terminal.';

async function cuerpoJson(r: Response): Promise<Record<string, unknown>> {
  try {
    const j: unknown = await r.json();
    return typeof j === 'object' && j !== null ? j as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

// Flujo OAuth de app de escritorio con PKCE S256 en loopback (05 §4.4). Devuelve el refresh token;
// no escribe archivos ni imprime nada: la URL sale solo por `mostrarUrl`.
export async function autorizar(o: {
  clientId: string; clientSecret: string; cuenta: string;
  mostrarUrl: (url: string) => void;
  fetch?: typeof fetch;
  espera?: number;
  scopes?: readonly string[];
}): Promise<string> {
  const scopesPedidos = o.scopes ?? [SCOPE];
  const pedir = o.fetch ?? globalThis.fetch;
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  const server = createServer();
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((ok, mal) => {
      server.once('error', mal);
      server.listen(0, '127.0.0.1', () => ok());
    });
    const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const vuelta = new Promise<URLSearchParams>((ok, mal) => {
      temporizador = setTimeout(() => mal(new AutorizacionFallida('tiempo_agotado')), o.espera ?? ESPERA_MS);
      let atendida = false;
      server.on('request', (req, res) => {
        const q = new URL(req.url ?? '/', redirect).searchParams;
        if (atendida || !(q.has('state') || q.has('code') || q.has('error'))) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('No encontrado');
          return;
        }
        atendida = true;
        // Texto fijo: no repite ningún parámetro de la URL. Se sigue cuando la respuesta ya salió.
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end(PAGINA, () => ok(q));
      });
    });
    o.mostrarUrl(`${AUTORIZAR}?${new URLSearchParams({
      client_id: o.clientId, redirect_uri: redirect, response_type: 'code', scope: scopesPedidos.join(' '),
      code_challenge: challenge, code_challenge_method: 'S256', state, login_hint: o.cuenta,
    })}`);
    const q = await vuelta;
    if (q.get('state') !== state) throw new AutorizacionFallida('state_distinto');
    const error = q.get('error');
    if (error !== null) throw new AutorizacionFallida(error === 'access_denied' ? 'consentimiento_rechazado' : 'error_de_google');
    const code = q.get('code');
    if (code === null) throw new AutorizacionFallida('sin_codigo');

    let canje: Response;
    try {
      canje = await pedir(TOKEN, {
        method: 'POST',
        body: new URLSearchParams({
          client_id: o.clientId, client_secret: o.clientSecret, code, code_verifier: verifier,
          grant_type: 'authorization_code', redirect_uri: redirect,
        }),
      });
    } catch {
      throw new AutorizacionFallida('red');
    }
    if (!canje.ok) throw new AutorizacionFallida('canje_rechazado');
    const token = await cuerpoJson(canje);
    const refresh = token.refresh_token;
    if (typeof refresh !== 'string' || refresh === '') throw new AutorizacionFallida('sin_refresh_token');
    const pedidos = new Set(scopesPedidos);
    const otorgados = new Set(typeof token.scope === 'string' ? token.scope.split(' ').filter(Boolean) : []);
    if (otorgados.size !== pedidos.size || [...pedidos].some((s) => !otorgados.has(s))) throw new AutorizacionFallida('scope_distinto');
    const acceso = token.access_token;
    if (typeof acceso !== 'string' || acceso === '') throw new AutorizacionFallida('perfil_fallido');

    let perfil: Response;
    try {
      perfil = await pedir(PERFIL, { method: 'GET', headers: { authorization: `Bearer ${acceso}` } });
    } catch {
      throw new AutorizacionFallida('red');
    }
    if (!perfil.ok) throw new AutorizacionFallida('perfil_fallido');
    const email = (await cuerpoJson(perfil)).emailAddress;
    if (typeof email !== 'string' || email === '') throw new AutorizacionFallida('perfil_fallido');
    if (email.toLowerCase() !== o.cuenta.toLowerCase()) throw new AutorizacionFallida('cuenta_distinta');
    return refresh;
  } finally {
    clearTimeout(temporizador);
    server.closeAllConnections();
    server.close();
  }
}
