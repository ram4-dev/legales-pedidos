import { request } from 'node:http';
import { crearReloj } from '../src/servidor/reloj.ts';
import { iniciar } from '../src/servidor/http.ts';
import type { Servidor } from '../src/servidor/http.ts';

export const RELOJ_FIJO = '2026-12-06T12:00:00.000Z';
// Estrictamente creciente desde una fecha fija: los tests no dependen de la hora real.
export const relojFijo = (): (() => string) => crearReloj(() => Date.parse(RELOJ_FIJO));

export const TRAMPAS = {
  asunto: 'asunto-trampa-7f3a',
  cuerpo: 'cuerpo-trampa-7f3a',
} as const;

export const T_INC = 'Necesito un NDA';
export const T_RESP = 'Es con Acme SA para evaluar integracion';

export interface Respuesta { readonly status: number; readonly cabeceras: Record<string, string | string[] | undefined>; readonly texto: string }

export async function levantar(): Promise<Servidor> {
  return iniciar({ puerto: 0, reloj: relojFijo(), avisar: () => {} });
}

export interface Pedido {
  readonly metodo?: string;
  readonly ruta: string;
  readonly xUser?: string | readonly string[];
  readonly cuerpo?: unknown;
}

// node:http y no fetch: permite repetir cabeceras y mandar rutas sin normalizar.
export function pedir(puerto: number, p: Pedido): Promise<Respuesta> {
  return new Promise((resolver, rechazar) => {
    const cabeceras: Record<string, string | string[]> = {};
    if (p.xUser !== undefined) cabeceras['x-user'] = typeof p.xUser === 'string' ? p.xUser : [...p.xUser];
    const cuerpo = p.cuerpo === undefined ? undefined : JSON.stringify(p.cuerpo);
    if (cuerpo !== undefined) cabeceras['content-type'] = 'application/json';
    const req = request({ host: '127.0.0.1', port: puerto, method: p.metodo ?? 'GET', path: p.ruta, headers: cabeceras }, (res) => {
      const trozos: Buffer[] = [];
      res.on('data', (t: Buffer) => trozos.push(t));
      res.on('end', () => resolver({ status: res.statusCode ?? 0, cabeceras: res.headers, texto: Buffer.concat(trozos).toString('utf8') }));
    });
    req.on('error', rechazar);
    req.end(cuerpo);
  });
}

// Atajo: manda un mensaje como `usuario` y devuelve el JSON de la respuesta.
export async function mandar(puerto: number, usuario: string, cuerpo: Record<string, unknown>): Promise<Respuesta & { json: Record<string, string> }> {
  const r = await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: usuario, cuerpo });
  return { ...r, json: JSON.parse(r.texto) as Record<string, string> };
}
