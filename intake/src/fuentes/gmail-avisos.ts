import { errorInesperado } from '../errores.ts';

export const PULL_MAX = 100;
export const RENOVACION_MS = 24 * 60 * 60 * 1000;
export const PAUSA_VACIO_MS = 1_000;
export const PAUSA_FALLA_MS = 10_000;
export const TOPE_PULL_MS = 30_000;
export const VARIABLES_AVISOS = {
  proyecto: 'GMAIL_PUBSUB_PROYECTO', topic: 'GMAIL_PUBSUB_TOPIC',
  suscripcion: 'GMAIL_PUBSUB_SUSCRIPCION',
} as const;

export class ConfigAvisosInvalida extends Error { override name = 'ConfigAvisosInvalida'; }
export interface ConfigAvisos { proyecto: string; topic: string; suscripcion: string }
export interface Aviso { emailAddress: string; historyId: string }                 // historyId: solo dígitos

// Lo que lanza un Suscriptor. El mensaje es solo código y estado: nunca lleva cuerpo, URL, tokens, secretos ni nombres de recursos.
export type CodigoErrorPubSub = 'red' | 'cuota_o_servidor' | 'no_autorizado' | 'permiso' | 'no_existe' | 'http';
export class ErrorPubSub extends Error {
  override name = 'ErrorPubSub';
  codigo: CodigoErrorPubSub;
  estado: number | null;
  transitorio: boolean;

  constructor(codigo: CodigoErrorPubSub, estado: number | null) {
    super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`));
    this.codigo = codigo;
    this.estado = estado;
    this.transitorio = codigo === 'red' || codigo === 'cuota_o_servidor';
  }
}

// Default de `crearAvisos` mientras no haya conexión real con Google. Mensaje cerrado, sin valores.
export class AvisosNoConectados extends Error {
  override name = 'AvisosNoConectados';
  constructor() {
    super('Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.');
  }
}

export interface MensajePubSub { ackId: string; data: string }                     // data: base64 (estándar o URL) de {"emailAddress","historyId"}
export interface Suscriptor {
  pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]>;                 // [] = nada; lanza ErrorPubSub; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
export interface ClienteWatch {
  cuenta(): Promise<string>;                                                       // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiracion: number }>;                           // users.watch; expiración en epoch ms
}
export interface ConexionAvisos { suscriptor: Suscriptor; watch: ClienteWatch }
export interface Continuo {
  topic: string;                                                                   // 'projects/<p>/topics/<t>'
  intervaloMs: number;                                                             // respaldo y reintento de watch
  suscriptor: Suscriptor; watch: ClienteWatch;
  sincronizar(): Promise<boolean>;                                                 // true = tanda guardada; false = falla transitoria ya informada (o corte); lanza = fatal
  ahora(): number; esperar(ms: number, señal: AbortSignal): Promise<void>;
  salida(texto: string): void; error(texto: string): void; señal: AbortSignal;
}

const NOMBRE_VALIDO = /^[A-Za-z0-9._~+%-]{1,255}$/;

// null = ninguna variable definida (sin avisos). Nunca incluye un valor en un mensaje.
export function leerConfigAvisos(env: NodeJS.ProcessEnv): ConfigAvisos | null {
  const claves = Object.keys(VARIABLES_AVISOS) as (keyof typeof VARIABLES_AVISOS)[];
  const valores: Partial<Record<keyof ConfigAvisos, string>> = {};
  for (const clave of claves) {
    const v = env[VARIABLES_AVISOS[clave]];
    if (typeof v === 'string' && v !== '') valores[clave] = v;
  }
  const faltantes = claves.filter((c) => valores[c] === undefined).map((c) => VARIABLES_AVISOS[c]);
  if (faltantes.length === claves.length) return null;
  if (faltantes.length > 0) {
    throw new ConfigAvisosInvalida(`Faltan variables de los avisos de Gmail (${faltantes.join(', ')}): definí las tres o ninguna.`);
  }
  for (const clave of ['proyecto', 'topic', 'suscripcion'] as const) {
    if (!NOMBRE_VALIDO.test(valores[clave] as string)) {
      throw new ConfigAvisosInvalida(`La variable ${VARIABLES_AVISOS[clave]} no es un nombre válido de Google Cloud.`);
    }
  }
  return valores as ConfigAvisos;
}

export function topicCompleto(c: ConfigAvisos): string {
  return `projects/${c.proyecto}/topics/${c.topic}`;
}

// Un aviso es un dato no confiable: parseo defensivo, null = ilegible.
export function decodificarAviso(data: string): Aviso | null {
  if (data === '') return null;
  let j: unknown;
  try {
    j = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));   // 'base64' de Node acepta el alfabeto estándar y el de URL
  } catch {
    return null;
  }
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return null;
  const { emailAddress, historyId } = j as Record<string, unknown>;
  const h = typeof historyId === 'number' && Number.isSafeInteger(historyId) && historyId >= 0 ? String(historyId) : historyId;
  if (typeof emailAddress !== 'string' || emailAddress === '' || typeof h !== 'string' || !/^\d{1,20}$/.test(h)) return null;
  return { emailAddress, historyId: h };
}

export function topeDePull(restoMs: number): number {
  return Math.min(Math.max(restoMs, 1_000), TOPE_PULL_MS);
}

// El ciclo del modo continuo (05 §4.2): renovar el watch, sincronizar, pedir avisos y confirmarlos solo después de
// guardar. Es un solo ciclo secuencial: no hay dos sincronizaciones a la vez ni hace falta ningún candado.
// Vuelve solo al abortar la señal; lanza ante un error fatal.
export async function correrContinuo(c: Continuo): Promise<void> {
  const segundos = Math.round(c.intervaloMs / 1000);
  const transitorio = (e: unknown) => (e as { transitorio?: unknown } | null)?.transitorio === true;
  const tiempoAgotado = (e: unknown) => e instanceof DOMException && e.name === 'TimeoutError';
  // Solo los errores propios (ErrorGmail, ErrorPubSub: tienen `transitorio: boolean`) tienen mensaje cerrado; de los demás solo name y code.
  const texto = (e: unknown) => typeof (e as { transitorio?: unknown } | null)?.transitorio === 'boolean' ? (e as Error).message : errorInesperado(e);
  const pausar = async (ms: number) => {
    try {
      await c.esperar(ms, c.señal);
    } catch (e) {
      if (!c.señal.aborted) throw e;
    }
  };
  let cuentaPropia: string | null = null;
  let proximaRenovacion = 0;
  let proximoRespaldo = 0;

  async function renovar(alArrancar: boolean): Promise<void> {
    try {
      cuentaPropia ??= (await c.watch.cuenta()).toLowerCase();
      const { expiracion } = await c.watch.watch(c.topic);
      c.salida(`watch: vigente hasta ${new Date(expiracion).toISOString()}`);
      proximaRenovacion = c.ahora() + RENOVACION_MS;
    } catch (e) {
      if (c.señal.aborted) return;
      if (alArrancar && !transitorio(e)) throw e;                         // error de configuración
      c.error(`${texto(e)}; se reintenta en ${segundos} s`);
      proximaRenovacion = c.ahora() + c.intervaloMs;
    }
  }

  // El plazo del respaldo se reinicia tras cualquier intento (éxito o falla transitoria).
  async function sync(): Promise<boolean> {
    const ok = await c.sincronizar();
    proximoRespaldo = c.ahora() + c.intervaloMs;
    return ok;
  }

  async function confirmar(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      await c.suscriptor.ack(ids);
    } catch (e) {
      if (c.señal.aborted) return;
      if (!transitorio(e)) throw e;
      c.error(`${texto(e)}; los avisos se reentregarán`);
    }
  }

  await renovar(true);
  if (c.señal.aborted) return;
  await sync();                                                            // sincronización inicial, sin avisos en la mano
  for (;;) {
    if (c.señal.aborted) return;
    if (c.ahora() >= proximaRenovacion) {
      await renovar(false);
      if (c.señal.aborted) return;
    }
    let mensajes: MensajePubSub[];
    try {
      const señalPull = AbortSignal.any([c.señal, AbortSignal.timeout(topeDePull(proximoRespaldo - c.ahora()))]);
      mensajes = await c.suscriptor.pull(PULL_MAX, señalPull);
    } catch (e) {
      if (c.señal.aborted) return;
      if (tiempoAgotado(e)) {
        mensajes = [];                                                     // el tope del cliente venció: pull vacío
      } else if (transitorio(e)) {
        c.error(`${texto(e)}; se reintenta en ${PAUSA_FALLA_MS / 1000} s`);
        await pausar(PAUSA_FALLA_MS);
        if (c.señal.aborted) return;
        if (c.ahora() >= proximoRespaldo) await sync();                    // con Pub/Sub caído el respaldo corre igual; sin avisos, nada que confirmar
        continue;
      } else {
        throw e;
      }
    }
    let propios = 0;
    let maximo: bigint | null = null;
    const ignorados = { otra_cuenta: 0, ilegible: 0 };
    for (const m of mensajes) {
      const a = decodificarAviso(m.data);
      if (a === null) {
        ignorados.ilegible += 1;
      } else if (cuentaPropia !== null && a.emailAddress.toLowerCase() !== cuentaPropia) {
        ignorados.otra_cuenta += 1;
      } else {
        propios += 1;
        const h = BigInt(a.historyId);
        if (maximo === null || h > maximo) maximo = h;
      }
    }
    if (propios > 0) c.salida(`avisos: ${propios} recibidos (historyId máx ${maximo})`);
    for (const codigo of ['otra_cuenta', 'ilegible'] as const) {
      if (ignorados[codigo] > 0) c.salida(`avisos: ${ignorados[codigo]} ignorados (${codigo})`);
    }
    const enLaMano = mensajes.map((m) => m.ackId);
    if (propios === 0 && c.ahora() < proximoRespaldo) {                    // nada que sincronizar
      if (enLaMano.length === 0) await pausar(PAUSA_VACIO_MS);
      else await confirmar(enLaMano);
      continue;
    }
    const guardada = await sync();
    if (c.señal.aborted) return;
    if (!guardada) {                                                       // sin ack: se reentrega
      await pausar(PAUSA_FALLA_MS);
      continue;
    }
    await confirmar(enLaMano);                                             // solo lo que ya estaba en la mano al empezar
  }
}
