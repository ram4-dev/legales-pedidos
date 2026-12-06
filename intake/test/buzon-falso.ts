import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eml } from './ayudas.ts';
import type { ClienteGmail, MensajeRaw, PaginaHistorial } from '../src/fuentes/gmail.ts';
import { HistorialVencido } from '../src/fuentes/gmail.ts';
import type { ClienteWatch } from '../src/fuentes/gmail-avisos.ts';
import { SCOPE } from '../src/fuentes/oauth.ts';

interface Guardado { id: string; labelIds: string[]; raw: string; borrado: boolean }

// Buzón en memoria con la semántica de Gmail que usa sincronizar (05 §9.1).
export class BuzonFalso implements ClienteGmail, ClienteWatch {
  porPagina = 100;
  minimoValido = 0;                              // historial(desde) con Number(desde) < minimoValido lanza HistorialVencido
  fallarEn: string | null = null;                // mensajeRaw(fallarEn) lanza this.error()
  error: () => Error = () => new Error('fallo de prueba');
  cuentaPropia = 'legales@empresa.test';
  expiracion = Date.UTC(2026, 11, 13, 10, 0, 0);   // 1797156000000 -> 2026-12-13T10:00:00.000Z
  watches: string[] = [];                        // topic de cada watch()
  cuentas = 0;                                   // cantidad de llamadas a cuenta()
  falloWatch: (() => Error) | null = null;       // si está, watch() lanza esto
  llamadas: string[] = [];                       // 'profile' | `history ${desde} ${pagina ?? '-'}` | `list ${cota}` | `get ${id}`
  #historyId = 1000;
  #registros: { hid: number; id: string }[] = [];
  #mensajes = new Map<string, Guardado>();       // en orden de llegada

  agregar(id: string, contenido: Uint8Array | string, labelIds: string[] = ['INBOX'], o: { padding?: boolean } = {}): void {
    if (this.#mensajes.has(id)) throw new Error(`id repetido en el buzón: ${id}`);
    const bytes = Buffer.from(contenido);
    const raw = o.padding === true
      ? bytes.toString('base64').replaceAll('+', '-').replaceAll('/', '_')
      : bytes.toString('base64url');
    this.#mensajes.set(id, { id, labelIds: [...labelIds], raw, borrado: false });
    this.#registrar(id);
  }

  etiquetar(id: string, labelIds: string[]): void {
    const m = this.#mensajes.get(id);
    if (m === undefined) throw new Error(`id inexistente en el buzón: ${id}`);
    m.labelIds = [...labelIds];
    this.#registrar(id);
  }

  borrar(id: string): void {
    const m = this.#mensajes.get(id);
    if (m === undefined) throw new Error(`id inexistente en el buzón: ${id}`);
    m.borrado = true;
  }

  #registrar(id: string): void {
    this.#historyId += 1;
    this.#registros.push({ hid: this.#historyId, id });
  }

  // cuenta() y watch() no escriben en `llamadas`: los tests de la sincronización comparan esa lista.
  async cuenta(): Promise<string> {
    this.cuentas += 1;
    return this.cuentaPropia;
  }

  async watch(topic: string): Promise<{ expiracion: number }> {
    this.watches.push(topic);
    if (this.falloWatch !== null) throw this.falloWatch();
    return { expiracion: this.expiracion };
  }

  async historyIdActual(): Promise<string> {
    this.llamadas.push('profile');
    return String(this.#historyId);
  }

  async historial(desde: string, pagina?: string): Promise<PaginaHistorial> {
    this.llamadas.push(`history ${desde} ${pagina ?? '-'}`);
    if (Number(desde) < this.minimoValido) throw new HistorialVencido();
    const nuevos = this.#registros.filter((r) => r.hid > Number(desde));
    const i = Number(pagina ?? 0);
    const fin = i + this.porPagina;
    return {
      ids: nuevos.slice(i, fin).map((r) => r.id),
      historyId: String(this.#historyId),
      ...(fin < nuevos.length ? { siguiente: String(fin) } : {}),
    };
  }

  async recientes(cota: number): Promise<{ ids: string[]; hayMas: boolean }> {
    this.llamadas.push(`list ${cota}`);
    const todos = [...this.#mensajes.values()].filter((m) => !m.borrado && m.labelIds.includes('INBOX')).reverse();
    return { ids: todos.slice(0, cota).map((m) => m.id), hayMas: todos.length > cota };
  }

  async mensajeRaw(id: string): Promise<MensajeRaw | null> {
    this.llamadas.push(`get ${id}`);
    if (id === this.fallarEn) throw this.error();
    const m = this.#mensajes.get(id);
    return m === undefined || m.borrado ? null : { id: m.id, labelIds: [...m.labelIds], raw: m.raw };
  }
}

// Entorno para los spawnSync: el de este proceso sin GMAIL_* ni INTAKE_BASE, más lo que defina el caso (05 §9.1).
export function envSinGmail(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [clave, valor] of Object.entries(process.env)) {
    if (!clave.startsWith('GMAIL_') && clave !== 'INTAKE_BASE') env[clave] = valor;
  }
  return { ...env, ...extra };
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

// Traduce el buzón falso a la API real de Gmail y al endpoint de token, para probar el cliente HTTP
// de punta a punta sin red (05 §9.1). Mientras queden `fallas`, cada GET a Gmail devuelve la primera.
export function fetchDeBuzon(b: BuzonFalso, o: { snippet?: string; fallas?: Response[] } = {}): typeof fetch {
  const fallas = o.fallas ?? [];
  const falso = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = init?.method ?? (entrada instanceof Request ? entrada.method : 'GET');
    if (metodo === 'POST' && url.href === URL_TOKEN) {
      return json({ access_token: 'acceso-de-prueba-no-real', expires_in: 3599, token_type: 'Bearer' });
    }
    const ruta = url.href.startsWith(`${API}/`) ? url.pathname.slice(new URL(API).pathname.length) : null;
    if (metodo === 'POST' && ruta === '/watch') {
      b.watches.push((JSON.parse(String(init?.body)) as { topicName: string }).topicName);
      const historyId = await b.historyIdActual();
      b.llamadas.pop();   // el watch no es una llamada de sincronización
      return json({ historyId, expiration: String(b.expiracion) });
    }
    if (metodo !== 'GET' || ruta === null) throw new Error('URL no prevista');
    const falla = fallas.shift();
    if (falla !== undefined) return falla;
    const p = url.searchParams;
    if (ruta === '/profile') return json({ emailAddress: b.cuentaPropia, historyId: await b.historyIdActual() });
    if (ruta === '/history') {
      let pagina: PaginaHistorial;
      try {
        pagina = await b.historial(p.get('startHistoryId') ?? '', p.get('pageToken') ?? undefined);
      } catch (e) {
        if (e instanceof HistorialVencido) return json({ error: { code: 404, message: 'Not Found' } }, 404);
        throw e;
      }
      return json({
        history: [{ id: pagina.historyId, messagesAdded: pagina.ids.map((id) => ({ message: { id, threadId: id } })) }],
        historyId: pagina.historyId,
        nextPageToken: pagina.siguiente,
      });
    }
    if (ruta === '/messages') {
      const r = await b.recientes(Number(p.get('maxResults')));
      return json({ messages: r.ids.map((id) => ({ id, threadId: id })), nextPageToken: r.hayMas ? 'mas' : undefined });
    }
    if (ruta.startsWith('/messages/') && p.get('format') === 'raw') {
      const m = await b.mensajeRaw(decodeURIComponent(ruta.slice('/messages/'.length)));
      if (m === null) return json({ error: { code: 404, message: 'Not Found' } }, 404);
      return json({ id: m.id, threadId: m.id, labelIds: m.labelIds, snippet: o.snippet ?? '', raw: m.raw });
    }
    throw new Error('URL no prevista');
  };
  return falso as typeof fetch;
}

const CORREOS_DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo/correo/', import.meta.url));

// Los 12 .eml de la bandeja de demo en orden alfabético, con el nombre sin extensión como id de Gmail.
export const demo = () => readdirSync(CORREOS_DEMO).filter((a) => a.endsWith('.eml')).sort()
  .map((a) => ({ id: a.replace('.eml', ''), contenido: readFileSync(join(CORREOS_DEMO, a)) }));

// Pedido de NDA válido de prueba; `roto` no tiene From y da sin_remitente.
export const correo = (id: string, hora = '10:00', de = 'laura.gomez@empresa.test') => eml(
  [`From: ${de}`, 'To: legales@empresa.test', `Date: Mon, 16 Nov 2026 ${hora}:00 +0000`, `Message-ID: <${id}@empresa.test>`, 'Subject: NDA con Acme Logistica S.A.'],
  'Necesito un NDA con Acme Logistica S.A. para evaluar la integracion del sistema de envios.');
export const roto = eml(['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <roto@empresa.test>', 'Subject: Clausula reservada de prueba'],
  'Texto reservado del mail ilegible de prueba');

export interface Pagina { estado: number; texto: string }

// «Navegador» de los tests de OAuth: vuelve al loopback con el state de la URL y code=codigo-de-prueba, salvo lo que
// cambie el caso. Es el único fetch real de estos tests y solo va a 127.0.0.1. No rechaza nunca: un fallo da estado 0.
export async function navegador(url: string, cambiar: (p: URLSearchParams) => void = () => {}): Promise<Pagina> {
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

export interface PedidoGoogle { url: string; metodo: string; cuerpo: URLSearchParams | null; autorizacion: string | null }
export type RespuestaGoogle = { estado?: number; cuerpo?: unknown } | 'red';

// Google falso para el canje de token y el perfil. Anota cada pedido en `pedidos`.
export function fetchGoogle(o: { canje?: RespuestaGoogle; perfil?: RespuestaGoogle } = {}): typeof fetch & { pedidos: PedidoGoogle[] } {
  const pedidos: PedidoGoogle[] = [];
  const responder = (r: RespuestaGoogle, cuerpo: unknown): Response => {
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
