import { SECRET_ENV } from '../contract/index.ts';
import type { InternalDestination } from '../contract/index.ts';

export const PORT_ERROR = 'app: invalid PORT';
export const ERROR_URL = 'app: invalid PERMISSIONS_URL';
export const SECRET_MISSING_ERROR = 'app: missing SERVICES_SECRET';
export const SECRET_ERROR = 'app: invalid SERVICES_SECRET';

export type Env =
  | { readonly kind: 'ok'; readonly port: number; readonly permissions: InternalDestination }
  | { readonly kind: 'error'; readonly message: string };

const error = (message: string): Env => ({ kind: 'error', message });
const LOOPBACK: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

const validPort = (p: string): boolean => /^\d{1,5}$/.test(p) && Number(p) <= 65535;

// Un origen sin credenciales, path, query ni fragmento; http:// solo hacia la propia máquina. undefined si no lo es.
function validSource(text: string): string | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  const validProtocol = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname));
  if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '' || !validProtocol) return undefined;
  return url.origin;
}

// Orden: PUERTO, URL_PERMISOS, SECRETO_SERVICIOS. Ningún mensaje lleva el valor recibido.
export function readEnv(env: Readonly<Record<string, string | undefined>>): Env {
  const p = env['PORT'] ?? '8023';
  if (!validPort(p)) return error(PORT_ERROR);
  const url = validSource(env['PERMISSIONS_URL'] ?? 'http://127.0.0.1:8022');
  if (url === undefined) return error(ERROR_URL);
  const s = env[SECRET_ENV];
  if (s === undefined || s === '') return error(SECRET_MISSING_ERROR);
  if (!/^[\x21-\x7e]+$/.test(s)) return error(SECRET_ERROR);   // el mismo criterio que permissions-api: los dos derivan la clave HMAC del mismo texto
  return { kind: 'ok', port: Number(p), permissions: { url, secret: s } };
}
