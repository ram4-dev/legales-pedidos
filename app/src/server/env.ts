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

// An origin with no credentials, path, query or fragment; http:// only to the local machine. undefined otherwise.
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

// Order: PORT, PERMISSIONS_URL, SERVICES_SECRET. No message includes the received value.
export function readEnv(env: Readonly<Record<string, string | undefined>>): Env {
  const p = env['PORT'] ?? '8023';
  if (!validPort(p)) return error(PORT_ERROR);
  const url = validSource(env['PERMISSIONS_URL'] ?? 'http://127.0.0.1:8022');
  if (url === undefined) return error(ERROR_URL);
  const s = env[SECRET_ENV];
  if (s === undefined || s === '') return error(SECRET_MISSING_ERROR);
  if (!/^[\x21-\x7e]+$/.test(s)) return error(SECRET_ERROR);   // same rule as permissions-api: both derive the HMAC key from the same text
  return { kind: 'ok', port: Number(p), permissions: { url, secret: s } };
}
