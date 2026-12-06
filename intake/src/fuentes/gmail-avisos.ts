export const PULL_MAX = 100;
export const RENOVACION_MS = 24 * 60 * 60 * 1000;
export const PAUSA_VACIO_MS = 1_000;
export const PAUSA_FALLA_MS = 10_000;
export const TOPE_PULL_MS = 30_000;
export const VARIABLES_AVISOS = {
  proyecto: 'GMAIL_PUBSUB_PROYECTO', topic: 'GMAIL_PUBSUB_TOPIC',
  suscripcion: 'GMAIL_PUBSUB_SUSCRIPCION', credenciales: 'GMAIL_PUBSUB_CREDENCIALES',
} as const;

export class ConfigAvisosInvalida extends Error { override name = 'ConfigAvisosInvalida'; }
export interface ConfigAvisos { proyecto: string; topic: string; suscripcion: string; credenciales: string }  // credenciales = ruta
export interface Aviso { emailAddress: string; historyId: string }                 // historyId: solo dígitos

export interface MensajePubSub { ackId: string; data: string }                     // data: base64 (estándar o URL) de {"emailAddress","historyId"}
export interface Suscriptor {
  pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]>;                 // [] = nada; lanza ErrorPubSub; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
export interface ClienteWatch {
  cuenta(): Promise<string>;                                                       // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiracion: number }>;                           // users.watch; expiración en epoch ms
}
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
    throw new ConfigAvisosInvalida(`Faltan variables de los avisos de Gmail (${faltantes.join(', ')}): definí las cuatro o ninguna.`);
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
