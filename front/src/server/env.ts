export const PORT_ERROR = 'front: invalid PORT';
export const ERROR_APP_URL = 'front: invalid APP_URL';

export type Env =
  | { readonly kind: 'ok'; readonly port: number; readonly app: string }
  | { readonly kind: 'error'; readonly message: string };

const error = (message: string): Env => ({ kind: 'error', message });
const LOOPBACK: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

// Un origen sin credenciales, path, query ni fragmento; en http, solo hacia la propia máquina. undefined si no lo es.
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

// Orden: PUERTO, APP_URL. Ningún mensaje lleva el valor recibido. El front no recibe el secreto entre servicios.
export function readEnv(env: Readonly<Record<string, string | undefined>>): Env {
  const p = env['PORT'] ?? '8024';
  if (!/^\d{1,5}$/.test(p) || Number(p) > 65535) return error(PORT_ERROR);
  const app = validSource(env['APP_URL'] ?? 'http://127.0.0.1:8023');
  if (app === undefined) return error(ERROR_APP_URL);
  return { kind: 'ok', port: Number(p), app };
}
