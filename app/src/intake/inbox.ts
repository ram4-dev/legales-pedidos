import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Directory, ReadError, Expected, IncomingMessage } from './types.ts';
import { readChat } from './readers/chat.ts';
import { ReadFailure, readEmail } from './readers/email.ts';

export class InvalidInbox extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidInbox';
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasCode(e: unknown, code: string): boolean {
  return e instanceof Error && 'code' in e && e.code === code;
}

function isNotFound(e: unknown): boolean {
  return hasCode(e, 'ENOENT');
}

async function readInboxJson(path: string, file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(join(path, file), 'utf8');
  } catch (e) {
    if (isNotFound(e)) throw new InvalidInbox(`Falta ${file} en la bandeja ${path}`);
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidInbox(`${file} no es JSON válido en la bandeja ${path}`);
  }
}

async function readDirectory(path: string): Promise<Directory> {
  const data = await readInboxJson(path, 'directory.json');
  if (!isObject(data)) throw new InvalidInbox(`directory.json debe ser un objeto en la bandeja ${path}`);
  // Sin prototipo: una clave "__proto__" se guarda como propiedad propia en vez de pasar por el setter.
  const directory: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, email] of Object.entries(data)) {
    if (typeof email !== 'string' || !email.includes('@')) {
      throw new InvalidInbox(`directory.json tiene un valor que no es un email en la bandeja ${path}`);
    }
    directory[id] = email.trim().toLowerCase();
  }
  return directory;
}

async function readExpected(path: string): Promise<Expected | null> {
  try {
    await stat(join(path, 'expected.json'));
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
  const data = await readInboxJson(path, 'expected.json');
  if (
    !isObject(data) ||
    !Array.isArray(data.requests) ||
    !Array.isArray(data.possibleDuplicates) ||
    !Array.isArray(data.readErrors)
  ) {
    throw new InvalidInbox(`expected.json no tiene la forma esperada en la bandeja ${path}`);
  }
  return data as unknown as Expected;
}

// Nombres de los archivos de una subcarpeta con la extensión dada, en orden alfabético.
async function list(path: string, folder: string, extension: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(join(path, folder));
  } catch (e) {
    if (isNotFound(e)) return [];
    if (hasCode(e, 'ENOTDIR')) throw new InvalidInbox(`${folder} no es una carpeta en la bandeja ${path}`);
    throw e;
  }
  const files: string[] = [];
  for (const name of names.sort()) {
    if (!name.endsWith(extension)) continue;
    try {
      // lstat: los enlaces simbólicos no se siguen, cuentan como "otros archivos".
      if ((await lstat(join(path, folder, name))).isFile()) files.push(name);
    } catch (e) {
      if (!isNotFound(e)) throw e;
    }
  }
  return files;
}

export async function readInbox(
  path: string,
): Promise<{ messages: IncomingMessage[]; errors: ReadError[]; expected: Expected | null }> {
  let info;
  try {
    info = await stat(path);
  } catch (e) {
    if (isNotFound(e)) throw new InvalidInbox(`La bandeja ${path} no existe`);
    throw e;
  }
  if (!info.isDirectory()) throw new InvalidInbox(`La bandeja ${path} no es una carpeta`);

  const directory = await readDirectory(path);
  const messages: IncomingMessage[] = [];
  const errors: ReadError[] = [];

  async function attempt(file: string, read: () => Promise<IncomingMessage>): Promise<void> {
    try {
      messages.push(await read());
    } catch (e) {
      if (!(e instanceof ReadFailure)) throw e;
      errors.push({ file, reason: e.reason });
    }
  }

  for (const name of await list(path, 'email', '.eml')) {
    await attempt(`email/${name}`, async () => readEmail(name, await readFile(join(path, 'email', name))));
  }
  for (const name of await list(path, 'chat', '.json')) {
    await attempt(`chat/${name}`, async () =>
      readChat(name, await readFile(join(path, 'chat', name), 'utf8'), directory),
    );
  }

  return { messages, errors, expected: await readExpected(path) };
}
