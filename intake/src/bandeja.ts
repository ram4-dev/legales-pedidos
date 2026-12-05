import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Directorio, ErrorLectura, Esperado, MensajeEntrante } from './tipos.ts';
import { leerChat } from './lectores/chat.ts';
import { ErrorDeLectura, leerCorreo } from './lectores/correo.ts';

export class BandejaInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'BandejaInvalida';
  }
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function tieneCodigo(e: unknown, codigo: string): boolean {
  return e instanceof Error && 'code' in e && e.code === codigo;
}

function esNoEncontrado(e: unknown): boolean {
  return tieneCodigo(e, 'ENOENT');
}

async function leerJsonDeBandeja(ruta: string, archivo: string): Promise<unknown> {
  let texto: string;
  try {
    texto = await readFile(join(ruta, archivo), 'utf8');
  } catch (e) {
    if (esNoEncontrado(e)) throw new BandejaInvalida(`Falta ${archivo} en la bandeja ${ruta}`);
    throw e;
  }
  try {
    return JSON.parse(texto);
  } catch {
    throw new BandejaInvalida(`${archivo} no es JSON válido en la bandeja ${ruta}`);
  }
}

async function leerDirectorio(ruta: string): Promise<Directorio> {
  const datos = await leerJsonDeBandeja(ruta, 'directorio.json');
  if (!esObjeto(datos)) throw new BandejaInvalida(`directorio.json debe ser un objeto en la bandeja ${ruta}`);
  // Sin prototipo: una clave "__proto__" se guarda como propiedad propia en vez de pasar por el setter.
  const directorio: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, email] of Object.entries(datos)) {
    if (typeof email !== 'string' || !email.includes('@')) {
      throw new BandejaInvalida(`directorio.json tiene un valor que no es un email en la bandeja ${ruta}`);
    }
    directorio[id] = email.trim().toLowerCase();
  }
  return directorio;
}

async function leerEsperado(ruta: string): Promise<Esperado | null> {
  try {
    await stat(join(ruta, 'esperado.json'));
  } catch (e) {
    if (esNoEncontrado(e)) return null;
    throw e;
  }
  const datos = await leerJsonDeBandeja(ruta, 'esperado.json');
  if (
    !esObjeto(datos) ||
    !Array.isArray(datos.pedidos) ||
    !Array.isArray(datos.posiblesDuplicados) ||
    !Array.isArray(datos.erroresLectura)
  ) {
    throw new BandejaInvalida(`esperado.json no tiene la forma esperada en la bandeja ${ruta}`);
  }
  return datos as unknown as Esperado;
}

// Nombres de los archivos de una subcarpeta con la extensión dada, en orden alfabético.
async function listar(ruta: string, carpeta: string, extension: string): Promise<string[]> {
  let nombres: string[];
  try {
    nombres = await readdir(join(ruta, carpeta));
  } catch (e) {
    if (esNoEncontrado(e)) return [];
    if (tieneCodigo(e, 'ENOTDIR')) throw new BandejaInvalida(`${carpeta} no es una carpeta en la bandeja ${ruta}`);
    throw e;
  }
  const archivos: string[] = [];
  for (const nombre of nombres.sort()) {
    if (!nombre.endsWith(extension)) continue;
    try {
      // lstat: los enlaces simbólicos no se siguen, cuentan como "otros archivos".
      if ((await lstat(join(ruta, carpeta, nombre))).isFile()) archivos.push(nombre);
    } catch (e) {
      if (!esNoEncontrado(e)) throw e;
    }
  }
  return archivos;
}

export async function leerBandeja(
  ruta: string,
): Promise<{ mensajes: MensajeEntrante[]; errores: ErrorLectura[]; esperado: Esperado | null }> {
  let info;
  try {
    info = await stat(ruta);
  } catch (e) {
    if (esNoEncontrado(e)) throw new BandejaInvalida(`La bandeja ${ruta} no existe`);
    throw e;
  }
  if (!info.isDirectory()) throw new BandejaInvalida(`La bandeja ${ruta} no es una carpeta`);

  const directorio = await leerDirectorio(ruta);
  const mensajes: MensajeEntrante[] = [];
  const errores: ErrorLectura[] = [];

  async function intentar(archivo: string, leer: () => Promise<MensajeEntrante>): Promise<void> {
    try {
      mensajes.push(await leer());
    } catch (e) {
      if (!(e instanceof ErrorDeLectura)) throw e;
      errores.push({ archivo, motivo: e.motivo });
    }
  }

  for (const nombre of await listar(ruta, 'correo', '.eml')) {
    await intentar(`correo/${nombre}`, async () => leerCorreo(nombre, await readFile(join(ruta, 'correo', nombre))));
  }
  for (const nombre of await listar(ruta, 'chat', '.json')) {
    await intentar(`chat/${nombre}`, async () =>
      leerChat(nombre, await readFile(join(ruta, 'chat', nombre), 'utf8'), directorio),
    );
  }

  return { mensajes, errores, esperado: await leerEsperado(ruta) };
}
