import { ENTORNO_SECRETO } from '../contrato/index.ts';
import type { DestinoInterno } from '../contrato/index.ts';

export const ERROR_PUERTO = 'app: PUERTO inválido';
export const ERROR_URL = 'app: URL_PERMISOS inválida';
export const ERROR_FALTA_SECRETO = 'app: falta SECRETO_SERVICIOS';
export const ERROR_SECRETO = 'app: SECRETO_SERVICIOS inválido';

export type Entorno =
  | { readonly clase: 'ok'; readonly puerto: number; readonly permisos: DestinoInterno }
  | { readonly clase: 'error'; readonly mensaje: string };

const error = (mensaje: string): Entorno => ({ clase: 'error', mensaje });
const LOOPBACK: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

const puertoValido = (p: string): boolean => /^\d{1,5}$/.test(p) && Number(p) <= 65535;

// Un origen sin credenciales, path, query ni fragmento; http:// solo hacia la propia máquina. undefined si no lo es.
function origenValido(texto: string): string | undefined {
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    return undefined;
  }
  const protocoloValido = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname));
  if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '' || !protocoloValido) return undefined;
  return url.origin;
}

// Orden: PUERTO, URL_PERMISOS, SECRETO_SERVICIOS. Ningún mensaje lleva el valor recibido.
export function leerEntorno(env: Readonly<Record<string, string | undefined>>): Entorno {
  const p = env['PUERTO'] ?? '8023';
  if (!puertoValido(p)) return error(ERROR_PUERTO);
  const url = origenValido(env['URL_PERMISOS'] ?? 'http://127.0.0.1:8022');
  if (url === undefined) return error(ERROR_URL);
  const s = env[ENTORNO_SECRETO];
  if (s === undefined || s === '') return error(ERROR_FALTA_SECRETO);
  if (!/^[\x21-\x7e]+$/.test(s)) return error(ERROR_SECRETO);   // el mismo criterio que api-permisos: los dos derivan la clave HMAC del mismo texto
  return { clase: 'ok', puerto: Number(p), permisos: { url, secreto: s } };
}
