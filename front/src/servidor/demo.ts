import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { leerBandeja } from '../../../intake/src/bandeja.ts';
import { leerChat } from '../../../intake/src/lectores/chat.ts';
import { ErrorDeLectura, leerCorreo } from '../../../intake/src/lectores/correo.ts';
import type { Directorio, ErrorLectura, MensajeEntrante } from '../../../intake/src/tipos.ts';
import type { ArchivoDemo } from './circuito.ts';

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
      if ((await lstat(join(ruta, carpeta, nombre))).isFile()) lista.push({ archivo: `${carpeta}/${nombre}`, canal });
    }
  }
  return lista;
}

// Mismo criterio que intake/src/bandeja.ts: objeto sin prototipo y emails en minúsculas.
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
