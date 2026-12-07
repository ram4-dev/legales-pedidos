import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { leerBandeja } from '../../../app/src/intake/bandeja.ts';
import { leerChat } from '../../../app/src/intake/lectores/chat.ts';
import { ErrorDeLectura, bytesDeAdjuntosDeCorreo, leerCorreo } from '../../../app/src/intake/lectores/correo.ts';
import type { Directorio, ErrorLectura, MensajeEntrante } from '../../../app/src/intake/tipos.ts';
import type { ArchivoDemo } from './circuito.ts';

// Qué prueba cada archivo de app/src/intake/fixtures/bandeja-demo (ver su esperado.json).
const CASOS: Readonly<Record<string, string>> = {
  'correo/m01.eml': 'NDA completo (Laura)',
  'correo/m02.eml': 'Proveedor completo (Martín)',
  'correo/m03.eml': 'Revisión con adjunto (Diego)',
  'correo/m04.eml': 'Proveedor incompleto (Ana)',
  'correo/m05.eml': 'Respuesta en el hilo de m04 que completa',
  'correo/m06.eml': 'Completa c04 citando su ID',
  'correo/m07.eml': 'Posible duplicado de m01 (Diego)',
  'correo/m08.eml': 'NDA completo (Sofía)',
  'correo/m09.eml': 'Revisión sin adjunto (Laura)',
  'correo/m10.eml': 'Respuesta de m09 con el adjunto que faltaba',
  'correo/m11.eml': 'Mismo pedido que m02, diez días después',
  'correo/m12.eml': 'Menciona el ID de otra persona: pedido nuevo',
  'chat/c01.json': 'Duplicado de m01 por chat',
  'chat/c02.json': 'Mismo pedido que m02, de otra persona',
  'chat/c03.json': 'Duplicado de m03, con el mismo adjunto',
  'chat/c04.json': 'NDA incompleto por chat',
  'chat/c05.json': 'Pedido sin tipo (Laura)',
  'chat/c06.json': 'Respuesta en el hilo de c05 con el tipo',
  'chat/c07.json': 'Proveedor incompleto por chat',
  'chat/c08.json': 'Autor fuera del directorio: error de lectura',
};

const CARPETAS: readonly (readonly [string, '.eml' | '.json', ArchivoDemo['canal']])[] = [['correo', '.eml', 'correo'], ['chat', '.json', 'chat']];

// correo/*.eml y chat/*.json, solo archivos regulares (lstat), ordenados: correo primero.
export async function listarDemo(ruta: string): Promise<readonly ArchivoDemo[]> {
  const lista: ArchivoDemo[] = [];
  for (const [carpeta, extension, canal] of CARPETAS) {
    let nombres: string[];
    try {
      nombres = (await readdir(join(ruta, carpeta))).sort();
    } catch {
      continue;
    }
    for (const nombre of nombres) {
      if (!nombre.endsWith(extension)) continue;
      if ((await lstat(join(ruta, carpeta, nombre))).isFile()) {
        const archivo = `${carpeta}/${nombre}`;
        lista.push({ archivo, canal, caso: CASOS[archivo] ?? 'Mensaje de prueba' });
      }
    }
  }
  return lista;
}

// Mismo criterio que app/src/intake/bandeja.ts: objeto sin prototipo y emails en minúsculas.
async function leerDirectorio(ruta: string): Promise<Directorio> {
  const datos = JSON.parse(await readFile(join(ruta, 'directorio.json'), 'utf8')) as Record<string, unknown>;
  const directorio: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, email] of Object.entries(datos)) if (typeof email === 'string') directorio[id] = email.trim().toLowerCase();
  return directorio;
}

// Solo recibe un `archivo` que ya está en listarDemo.
export async function leerArchivoDemo(ruta: string, archivo: string): Promise<{ mensajes: MensajeEntrante[]; errores: ErrorLectura[] }> {
  const [carpeta, nombre = ''] = archivo.split('/');
  try {
    const mensaje = carpeta === 'correo'
      ? await leerCorreo(nombre, await readFile(join(ruta, archivo)))
      : leerChat(nombre, await readFile(join(ruta, archivo), 'utf8'), await leerDirectorio(ruta));
    return { mensajes: [mensaje], errores: [] };
  } catch (e) {
    if (!(e instanceof ErrorDeLectura)) throw e;
    return { mensajes: [], errores: [{ archivo, motivo: e.motivo }] };
  }
}

export async function leerTodaLaDemo(ruta: string): Promise<{ mensajes: MensajeEntrante[]; errores: ErrorLectura[] }> {
  const { mensajes, errores } = await leerBandeja(ruta);
  return { mensajes, errores };
}

// Los lectores del Intake solo guardan el hash de cada adjunto. Para que quien toma el pedido pueda bajarlo,
// el simulador relee los archivos de la demo y guarda los bytes por SHA-256 (el mismo hash que calcula el Intake).
export async function bytesDeAdjuntos(ruta: string, archivos: readonly string[]): Promise<Map<string, Uint8Array>> {
  const bytes = new Map<string, Uint8Array>();
  const guardar = (b: Uint8Array): void => { bytes.set(createHash('sha256').update(b).digest('hex'), b); };
  for (const archivo of archivos) {
    try {
      const crudo = await readFile(join(ruta, archivo));
      if (archivo.startsWith('correo/')) {
        for (const b of await bytesDeAdjuntosDeCorreo(crudo)) guardar(b);
      } else {
        const { adjuntos } = JSON.parse(crudo.toString('utf8')) as { adjuntos?: { contenidoBase64?: unknown }[] };
        for (const a of adjuntos ?? []) if (typeof a.contenidoBase64 === 'string') guardar(Uint8Array.from(Buffer.from(a.contenidoBase64, 'base64')));
      }
    } catch {
      // Un archivo ilegible ya lo reporta el Intake como error de lectura.
    }
  }
  return bytes;
}
