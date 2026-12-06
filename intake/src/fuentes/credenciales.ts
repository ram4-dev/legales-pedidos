import { createPrivateKey, randomBytes } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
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

const dentro = (rotulo: string, ruta: string) => `El archivo de ${rotulo} ${ruta} queda dentro del repo; usá una ruta fuera de él.`;
const noRegular = (rotulo: string, ruta: string) => `El archivo de ${rotulo} ${ruta} no es un archivo regular.`;

export function rutaCredenciales(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const r = argumento ?? env[VARIABLES.archivo];
  return r === undefined || r === '' ? undefined : r;
}

interface OpcionesJson {
  opcional: boolean;                                        // un archivo que no existe da null en vez de error
  rotulo: string;                                           // cómo se nombra el archivo en los mensajes
  forma: string;                                            // qué debe tener el JSON, para el mensaje de «no es válido»
  valido: (obj: Record<string, unknown>) => boolean;
}

// Nunca incluye en un mensaje nada leído del archivo: solo la ruta, el modo octal y códigos de fs.
function leerJson(ruta: string, { opcional, rotulo, forma, valido }: OpcionesJson): Record<string, unknown> | null {
  const abs = resolve(ruta);
  const noSePudo = (err: unknown) => new CredencialesInvalidas(`No se pudo leer el archivo de ${rotulo} ${ruta}: ${codigoDe(err)}`);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    if (opcional && codigoDe(err) === 'ENOENT') return null;
    throw noSePudo(err);
  }
  if (dentroDelRepo(join(realDir, basename(abs)))) throw new CredencialesInvalidas(dentro(rotulo, ruta));
  let real: string;
  try {
    real = realpathSync(abs);
  } catch (err) {
    if (opcional && codigoDe(err) === 'ENOENT') return null;
    throw noSePudo(err);
  }
  if (dentroDelRepo(real)) throw new CredencialesInvalidas(dentro(rotulo, ruta));
  let mode: number;
  let texto: string;
  try {
    const st = statSync(real);
    if (!st.isFile()) throw new CredencialesInvalidas(noRegular(rotulo, ruta));
    mode = st.mode;
    if ((mode & 0o077) !== 0) {
      throw new CredencialesInvalidas(
        `El archivo de ${rotulo} ${ruta} tiene permisos demasiado abiertos (${(mode & 0o777).toString(8).padStart(4, '0')}); usá chmod 600.`);
    }
    texto = readFileSync(real, 'utf8');
  } catch (err) {
    if (err instanceof CredencialesInvalidas) throw err;
    throw noSePudo(err);
  }
  const invalido = new CredencialesInvalidas(`El archivo de ${rotulo} ${ruta} no es un JSON válido con ${forma}.`);
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    // El mensaje de JSON.parse trae un fragmento del texto: no se propaga.
    throw invalido;
  }
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) throw invalido;
  const obj = datos as Record<string, unknown>;
  if (!valido(obj)) throw invalido;
  return obj;
}

function leerArchivo(ruta: string, opcional: boolean): Record<string, unknown> | null {
  return leerJson(ruta, {
    opcional, rotulo: 'credenciales', forma: 'clientId, clientSecret y refreshToken',
    valido: (o) => CLAVES.every((k) => o[k] === undefined || typeof o[k] === 'string'),
  });
}

export interface CuentaDeServicio { email: string; clave: KeyObject }   // clave RSA privada ya parseada

// Archivo JSON de clave de una cuenta de servicio de Google Cloud: solo se usan client_email y private_key.
export function leerCuentaDeServicio(ruta: string): CuentaDeServicio {
  const forma = 'client_email y private_key (clave RSA)';
  const invalido = () => new CredencialesInvalidas(`El archivo de la cuenta de servicio ${ruta} no es un JSON válido con ${forma}.`);
  const o = leerJson(ruta, {
    opcional: false, rotulo: 'la cuenta de servicio', forma,
    valido: (x) => typeof x.client_email === 'string' && x.client_email !== '' && typeof x.private_key === 'string' && x.private_key !== '',
  });
  if (o === null) throw invalido();   // no ocurre: opcional es false
  let clave: KeyObject;
  try {
    clave = createPrivateKey(o.private_key as string);
    if (clave.asymmetricKeyType !== 'rsa') throw invalido();
  } catch {
    // El error de OpenSSL puede traer fragmentos de la clave: no se propaga.
    throw invalido();
  }
  return { email: o.client_email as string, clave };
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
  if (dentroDelRepo(destino)) throw new CredencialesInvalidas(dentro('credenciales', ruta));
  let st: ReturnType<typeof lstatSync> | undefined;
  try {
    st = lstatSync(destino);
  } catch (err) {
    if (codigoDe(err) !== 'ENOENT') throw noSePudo(err);
  }
  if (st !== undefined && !st.isFile()) throw new CredencialesInvalidas(noRegular('credenciales', ruta));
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
