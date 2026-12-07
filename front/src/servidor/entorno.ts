export const ERROR_PUERTO = 'front: PUERTO inválido';
export const ERROR_URL_APP = 'front: URL_APP inválida';
export const ERROR_URL_PERMISOS = 'front: URL_PERMISOS inválida';

export type Entorno =
  | { readonly clase: 'ok'; readonly puerto: number; readonly app: string; readonly permisos: string }
  | { readonly clase: 'error'; readonly mensaje: string };

const error = (mensaje: string): Entorno => ({ clase: 'error', mensaje });
const LOOPBACK: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

// Un origen sin credenciales, path, query ni fragmento; en http, solo hacia la propia máquina. undefined si no lo es.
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

// Orden: PUERTO, URL_APP, URL_PERMISOS. Ningún mensaje lleva el valor recibido. El front no recibe el secreto entre servicios.
export function leerEntorno(env: Readonly<Record<string, string | undefined>>): Entorno {
  const p = env['PUERTO'] ?? '8024';
  if (!/^\d{1,5}$/.test(p) || Number(p) > 65535) return error(ERROR_PUERTO);
  const app = origenValido(env['URL_APP'] ?? 'http://127.0.0.1:8023');
  if (app === undefined) return error(ERROR_URL_APP);
  const permisos = origenValido(env['URL_PERMISOS'] ?? 'http://127.0.0.1:8022');
  if (permisos === undefined) return error(ERROR_URL_PERMISOS);
  return { clase: 'ok', puerto: Number(p), app, permisos };
}
