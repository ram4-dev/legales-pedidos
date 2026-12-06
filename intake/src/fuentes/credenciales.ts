import { randomBytes } from 'node:crypto';
import {
  closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { dentroDelRepo } from '../rutas.ts';

export interface Credenciales { clientId: string; clientSecret: string; refreshToken: string }
export const VARIABLES = {
  clientId: 'GMAIL_CLIENT_ID', clientSecret: 'GMAIL_CLIENT_SECRET',
  refreshToken: 'GMAIL_REFRESH_TOKEN', archivo: 'GMAIL_CREDENCIALES',
} as const;
export class CredencialesInvalidas extends Error { override name = 'CredencialesInvalidas'; }

type Clave = keyof Credenciales;
const CLAVES: readonly Clave[] = ['clientId', 'clientSecret', 'refreshToken'];

function codigoDe(err: unknown): string {
  const c = (err as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : 'desconocido';
}

const dentro = (ruta: string) => `El archivo de credenciales ${ruta} queda dentro del repo; usá una ruta fuera de él.`;
const noRegular = (ruta: string) => `El archivo de credenciales ${ruta} no es un archivo regular.`;

export function rutaCredenciales(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const r = argumento ?? env[VARIABLES.archivo];
  return r === undefined || r === '' ? undefined : r;
}

// Nunca incluye en un mensaje nada leído del archivo: solo la ruta, el modo octal y códigos de fs.
function leerArchivo(ruta: string, opcional: boolean): Record<string, unknown> | null {
  const abs = resolve(ruta);
  const noSePudo = (err: unknown) => new CredencialesInvalidas(`No se pudo leer el archivo de credenciales ${ruta}: ${codigoDe(err)}`);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    if (opcional && codigoDe(err) === 'ENOENT') return null;
    throw noSePudo(err);
  }
  if (dentroDelRepo(join(realDir, basename(abs)))) throw new CredencialesInvalidas(dentro(ruta));
  let real: string;
  try {
    real = realpathSync(abs);
  } catch (err) {
    if (opcional && codigoDe(err) === 'ENOENT') return null;
    throw noSePudo(err);
  }
  if (dentroDelRepo(real)) throw new CredencialesInvalidas(dentro(ruta));
  let mode: number;
  let texto: string;
  try {
    const st = statSync(real);
    if (!st.isFile()) throw new CredencialesInvalidas(noRegular(ruta));
    mode = st.mode;
    if ((mode & 0o077) !== 0) {
      throw new CredencialesInvalidas(
        `El archivo de credenciales ${ruta} tiene permisos demasiado abiertos (${(mode & 0o777).toString(8).padStart(4, '0')}); usá chmod 600.`);
    }
    texto = readFileSync(real, 'utf8');
  } catch (err) {
    if (err instanceof CredencialesInvalidas) throw err;
    throw noSePudo(err);
  }
  const invalido = new CredencialesInvalidas(
    `El archivo de credenciales ${ruta} no es un JSON válido con clientId, clientSecret y refreshToken.`);
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    // El mensaje de JSON.parse trae un fragmento del texto: no se propaga.
    throw invalido;
  }
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) throw invalido;
  const obj = datos as Record<string, unknown>;
  for (const clave of CLAVES) {
    if (obj[clave] !== undefined && typeof obj[clave] !== 'string') throw invalido;
  }
  return obj;
}

function leer<K extends Clave>(claves: readonly K[], argumento: string | undefined, env: NodeJS.ProcessEnv, opcional: boolean): Pick<Credenciales, K> {
  const valores: Partial<Record<Clave, string>> = {};
  for (const clave of claves) {
    const v = env[VARIABLES[clave]];
    if (typeof v === 'string' && v !== '') valores[clave] = v;
  }
  const ruta = rutaCredenciales(argumento, env);
  if (ruta !== undefined && claves.some((c) => valores[c] === undefined)) {
    const archivo = leerArchivo(ruta, opcional);
    if (archivo !== null) {
      for (const clave of claves) {
        const v = archivo[clave];
        if (valores[clave] === undefined && typeof v === 'string' && v !== '') valores[clave] = v;
      }
    }
  }
  const faltantes = claves.filter((c) => valores[c] === undefined).map((c) => VARIABLES[c]);
  if (faltantes.length > 0) {
    throw new CredencialesInvalidas(
      `Faltan credenciales de Gmail (${faltantes.join(', ')}): definilas como variables de entorno o en el archivo de --credenciales o GMAIL_CREDENCIALES (${ruta ?? 'sin archivo'}).`);
  }
  return valores as Pick<Credenciales, K>;
}

export function leerCredenciales(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): Credenciales {
  return leer(CLAVES, argumento, env, false);
}

export function leerCliente(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): Pick<Credenciales, 'clientId' | 'clientSecret'> {
  return leer(['clientId', 'clientSecret'], argumento, env, true);
}

// Devuelve el destino real; lanza CredencialesInvalidas.
export function comprobarDestino(ruta: string): string {
  const abs = resolve(ruta);
  const noSePudo = (err: unknown) => new CredencialesInvalidas(`No se pudo guardar el archivo de credenciales ${ruta}: ${codigoDe(err)}`);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    throw noSePudo(err);
  }
  const destino = join(realDir, basename(abs));
  if (dentroDelRepo(destino)) throw new CredencialesInvalidas(dentro(ruta));
  let st: ReturnType<typeof lstatSync> | undefined;
  try {
    st = lstatSync(destino);
  } catch (err) {
    if (codigoDe(err) !== 'ENOENT') throw noSePudo(err);
  }
  if (st !== undefined && !st.isFile()) throw new CredencialesInvalidas(noRegular(ruta));
  return destino;
}

export function guardarCredenciales(ruta: string, c: Credenciales): void {
  const destino = comprobarDestino(ruta);
  const tmp = join(dirname(destino), `.${basename(destino)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  const json = `${JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret, refreshToken: c.refreshToken }, null, 2)}\n`;
  try {
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeFileSync(fd, json);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, destino);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw new CredencialesInvalidas(`No se pudo guardar el archivo de credenciales ${ruta}: ${codigoDe(err)}`);
  }
}
