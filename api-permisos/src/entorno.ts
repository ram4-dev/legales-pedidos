import { ENTORNO_SECRETO } from '../../app/src/contrato/index.ts';
import type { DestinoInterno } from '../../app/src/contrato/index.ts';

export const ERROR_PUERTO = 'api-permisos: PUERTO inválido';
export const ERROR_FALTA_URL = 'api-permisos: falta URL_APP';
export const ERROR_URL = 'api-permisos: URL_APP inválida';
export const ERROR_FALTA_SECRETO = 'api-permisos: falta SECRETO_SERVICIOS';
export const ERROR_SECRETO = 'api-permisos: SECRETO_SERVICIOS inválido';

export type Entorno =
  | { readonly clase: 'ok'; readonly puerto: number; readonly app: DestinoInterno }
  | { readonly clase: 'error'; readonly mensaje: string };

const error = (mensaje: string): Entorno => ({ clase: 'error', mensaje });
const LOOPBACK: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

// Orden: PUERTO, URL_APP, SECRETO_SERVICIOS. Ningún mensaje lleva el valor recibido.
export function leerEntorno(env: Readonly<Record<string, string | undefined>>): Entorno {
  const p = env['PUERTO'] ?? '8022';
  if (!/^\d{1,5}$/.test(p) || Number(p) > 65535) return error(ERROR_PUERTO);

  const u = env['URL_APP'];
  if (u === undefined || u === '') return error(ERROR_FALTA_URL);
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return error(ERROR_URL);
  }
  const protocoloValido = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname));
  if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '' || !protocoloValido) return error(ERROR_URL);

  const s = env[ENTORNO_SECRETO];
  if (s === undefined || s === '') return error(ERROR_FALTA_SECRETO);
  if (!/^[\x21-\x7e]+$/.test(s)) return error(ERROR_SECRETO);   // ASCII imprimible sin espacios: es la clave HMAC, y así app y permisos derivan la misma clave del mismo texto (Q3)
  return { clase: 'ok', puerto: Number(p), app: { url: url.origin, secreto: s } };
}
