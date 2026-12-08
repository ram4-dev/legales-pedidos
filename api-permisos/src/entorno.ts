import { ENTORNO_SECRETO } from '../../app/src/contrato/index.ts';

export const ERROR_PUERTO = 'api-permisos: PUERTO inválido';
export const ERROR_FALTA_SECRETO = 'api-permisos: falta SECRETO_SERVICIOS';
export const ERROR_SECRETO = 'api-permisos: SECRETO_SERVICIOS inválido';

export type Entorno =
  | { readonly clase: 'ok'; readonly puerto: number; readonly secreto: string }
  | { readonly clase: 'error'; readonly mensaje: string };

const error = (mensaje: string): Entorno => ({ clase: 'error', mensaje });

// Orden: PUERTO, SECRETO_SERVICIOS. Ningún mensaje lleva el valor recibido. No llama a ningún servicio: no necesita URLs.
export function leerEntorno(env: Readonly<Record<string, string | undefined>>): Entorno {
  const p = env['PUERTO'] ?? '8022';
  if (!/^\d{1,5}$/.test(p) || Number(p) > 65535) return error(ERROR_PUERTO);
  const s = env[ENTORNO_SECRETO];
  if (s === undefined || s === '') return error(ERROR_FALTA_SECRETO);
  if (!/^[\x21-\x7e]+$/.test(s)) return error(ERROR_SECRETO);   // ASCII imprimible sin espacios: es la clave HMAC, y así app y permisos derivan la misma clave del mismo texto (Q3)
  return { clase: 'ok', puerto: Number(p), secreto: s };
}
