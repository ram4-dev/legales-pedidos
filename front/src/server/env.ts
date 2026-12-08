export const PORT_ERROR = 'front: invalid PORT';
export const ERROR_APP_URL = 'front: invalid APP_URL';

export type Env =
  | { readonly kind: 'ok'; readonly port: number; readonly app: string }
  | { readonly kind: 'error'; readonly message: string };

const error = (message: string): Env => ({ kind: 'error', message });
const LOOPBACK: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

// An origin with no credentials, path, query or fragment; over http, only to this machine. undefined otherwise.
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

// Order: PORT, APP_URL. No message includes the received value. The front does not get the services secret.
export function readEnv(env: Readonly<Record<string, string | undefined>>): Env {
  const p = env['PORT'] ?? '8024';
  if (!/^\d{1,5}$/.test(p) || Number(p) > 65535) return error(PORT_ERROR);
  const app = validSource(env['APP_URL'] ?? 'http://127.0.0.1:8023');
  if (app === undefined) return error(ERROR_APP_URL);
  return { kind: 'ok', port: Number(p), app };
}
