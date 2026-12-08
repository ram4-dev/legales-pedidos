import { randomBytes } from 'node:crypto';
import {
  closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { insideRepo } from '../paths.ts';

export interface Credentials { clientId: string; clientSecret: string; refreshToken: string }
export const VARIABLES = {
  clientId: 'GMAIL_CLIENT_ID', clientSecret: 'GMAIL_CLIENT_SECRET',
  refreshToken: 'GMAIL_REFRESH_TOKEN', file: 'GMAIL_CREDENTIALS',
} as const;
export class InvalidCredentials extends Error { override name = 'InvalidCredentials'; }

type Key = keyof Credentials;
const KEYS: readonly Key[] = ['clientId', 'clientSecret', 'refreshToken'];

function codeOf(err: unknown): string {
  const c = (err as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : 'unknown';
}

const inside = (path: string) => `The credentials file ${path} is inside the repo; use a path outside it.`;
const noRegular = (path: string) => `The credentials file ${path} is not a regular file.`;

export function credentialPath(argument: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const r = argument ?? env[VARIABLES.file];
  return r === undefined || r === '' ? undefined : r;
}

// Never puts anything read from the file into a message: only the path, the octal mode and fs codes.
function readFile(path: string, optional: boolean): Record<string, unknown> | null {
  const abs = resolve(path);
  const couldNot = (err: unknown) => new InvalidCredentials(`Could not read the credentials file ${path}: ${codeOf(err)}`);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    if (optional && codeOf(err) === 'ENOENT') return null;
    throw couldNot(err);
  }
  if (insideRepo(join(realDir, basename(abs)))) throw new InvalidCredentials(inside(path));
  let real: string;
  try {
    real = realpathSync(abs);
  } catch (err) {
    if (optional && codeOf(err) === 'ENOENT') return null;
    throw couldNot(err);
  }
  if (insideRepo(real)) throw new InvalidCredentials(inside(path));
  let mode: number;
  let text: string;
  try {
    const st = statSync(real);
    if (!st.isFile()) throw new InvalidCredentials(noRegular(path));
    mode = st.mode;
    if ((mode & 0o077) !== 0) {
      throw new InvalidCredentials(
        `The credentials file ${path} has permissions that are too open (${(mode & 0o777).toString(8).padStart(4, '0')}); use chmod 600.`);
    }
    text = readFileSync(real, 'utf8');
  } catch (err) {
    if (err instanceof InvalidCredentials) throw err;
    throw couldNot(err);
  }
  const invalid = new InvalidCredentials(
    `The credentials file ${path} is not valid JSON with clientId, clientSecret and refreshToken.`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // The JSON.parse message carries a fragment of the text: it is not propagated.
    throw invalid;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw invalid;
  const obj = data as Record<string, unknown>;
  for (const key of KEYS) {
    if (obj[key] !== undefined && typeof obj[key] !== 'string') throw invalid;
  }
  return obj;
}

function read<K extends Key>(keys: readonly K[], argument: string | undefined, env: NodeJS.ProcessEnv, optional: boolean): Pick<Credentials, K> {
  const values: Partial<Record<Key, string>> = {};
  for (const key of keys) {
    const v = env[VARIABLES[key]];
    if (typeof v === 'string' && v !== '') values[key] = v;
  }
  const path = credentialPath(argument, env);
  if (path !== undefined && keys.some((c) => values[c] === undefined)) {
    const file = readFile(path, optional);
    if (file !== null) {
      for (const key of keys) {
        const v = file[key];
        if (values[key] === undefined && typeof v === 'string' && v !== '') values[key] = v;
      }
    }
  }
  const missing = keys.filter((c) => values[c] === undefined).map((c) => VARIABLES[c]);
  if (missing.length > 0) {
    throw new InvalidCredentials(
      `Missing Gmail credentials (${missing.join(', ')}): set them as environment variables or in the --credentials or GMAIL_CREDENTIALS file (${path ?? 'no file'}).`);
  }
  return values as Pick<Credentials, K>;
}

export function readCredentials(argument: string | undefined, env: NodeJS.ProcessEnv = process.env): Credentials {
  return read(KEYS, argument, env, false);
}

export function readClient(argument: string | undefined, env: NodeJS.ProcessEnv = process.env): Pick<Credentials, 'clientId' | 'clientSecret'> {
  return read(['clientId', 'clientSecret'], argument, env, true);
}

// Returns the real destination; throws InvalidCredentials.
export function checkDestination(path: string): string {
  const abs = resolve(path);
  const couldNot = (err: unknown) => new InvalidCredentials(`Could not save the credentials file ${path}: ${codeOf(err)}`);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    throw couldNot(err);
  }
  const destination = join(realDir, basename(abs));
  if (insideRepo(destination)) throw new InvalidCredentials(inside(path));
  let st: ReturnType<typeof lstatSync> | undefined;
  try {
    st = lstatSync(destination);
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') throw couldNot(err);
  }
  if (st !== undefined && !st.isFile()) throw new InvalidCredentials(noRegular(path));
  return destination;
}

export function saveCredentials(path: string, c: Credentials): void {
  const destination = checkDestination(path);
  const tmp = join(dirname(destination), `.${basename(destination)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  const json = `${JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret, refreshToken: c.refreshToken }, null, 2)}\n`;
  try {
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeFileSync(fd, json);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, destination);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw new InvalidCredentials(`Could not save the credentials file ${path}: ${codeOf(err)}`);
  }
}
