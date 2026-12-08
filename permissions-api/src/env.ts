import { SECRET_ENV } from '../../contract/src/index.ts';

export const PORT_ERROR = 'permissions-api: invalid PORT';
export const SECRET_MISSING_ERROR = 'permissions-api: missing SERVICES_SECRET';
export const SECRET_ERROR = 'permissions-api: invalid SERVICES_SECRET';

export type Env =
  | { readonly kind: 'ok'; readonly port: number; readonly secret: string }
  | { readonly kind: 'error'; readonly message: string };

const error = (message: string): Env => ({ kind: 'error', message });

// Order: PORT, SERVICES_SECRET. No message includes the received value. It calls no service, so it needs no URLs.
export function readEnv(env: Readonly<Record<string, string | undefined>>): Env {
  const p = env['PORT'] ?? '8022';
  if (!/^\d{1,5}$/.test(p) || Number(p) > 65535) return error(PORT_ERROR);
  const s = env[SECRET_ENV];
  if (s === undefined || s === '') return error(SECRET_MISSING_ERROR);
  if (!/^[\x21-\x7e]+$/.test(s)) return error(SECRET_ERROR);   // printable ASCII without spaces: it is the HMAC key, so app and permissions derive the same key from the same text (Q3)
  return { kind: 'ok', port: Number(p), secret: s };
}
