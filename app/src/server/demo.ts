import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readInbox } from '../intake/inbox.ts';
import { readChat } from '../intake/readers/chat.ts';
import { ReadFailure, emailAttachmentBytes, readEmail } from '../intake/readers/email.ts';
import type { Directory, ReadError, IncomingMessage } from '../intake/types.ts';
import type { DemoFile } from './circuit.ts';

// Qué prueba cada archivo de app/src/intake/fixtures/bandeja-demo (ver su esperado.json).
const CASES: Readonly<Record<string, string>> = {
  'email/m01.eml': 'NDA completo (Laura)',
  'email/m02.eml': 'Proveedor completo (Martín)',
  'email/m03.eml': 'Revisión con adjunto (Diego)',
  'email/m04.eml': 'Proveedor incompleto (Ana)',
  'email/m05.eml': 'Respuesta en el hilo de m04 que completa',
  'email/m06.eml': 'Completa c04 citando su ID',
  'email/m07.eml': 'Posible duplicado de m01 (Diego)',
  'email/m08.eml': 'NDA completo (Sofía)',
  'email/m09.eml': 'Revisión sin adjunto (Laura)',
  'email/m10.eml': 'Respuesta de m09 con el adjunto que faltaba',
  'email/m11.eml': 'Mismo pedido que m02, diez días después',
  'email/m12.eml': 'Menciona el ID de otra persona: pedido nuevo',
  'chat/c01.json': 'Duplicado de m01 por chat',
  'chat/c02.json': 'Mismo pedido que m02, de otra persona',
  'chat/c03.json': 'Duplicado de m03, con el mismo adjunto',
  'chat/c04.json': 'NDA incompleto por chat',
  'chat/c05.json': 'Pedido sin tipo (Laura)',
  'chat/c06.json': 'Respuesta en el hilo de c05 con el tipo',
  'chat/c07.json': 'Proveedor incompleto por chat',
  'chat/c08.json': 'Autor fuera del directorio: error de lectura',
};

const FOLDERS: readonly (readonly [string, '.eml' | '.json', DemoFile['channel']])[] = [['email', '.eml', 'email'], ['chat', '.json', 'chat']];

// correo/*.eml y chat/*.json, solo archivos regulares (lstat), ordenados: correo primero.
export async function listDemo(path: string): Promise<readonly DemoFile[]> {
  const list: DemoFile[] = [];
  for (const [folder, extension, channel] of FOLDERS) {
    let names: string[];
    try {
      names = (await readdir(join(path, folder))).sort();
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(extension)) continue;
      if ((await lstat(join(path, folder, name))).isFile()) {
        const file = `${folder}/${name}`;
        list.push({ file, channel, testCase: CASES[file] ?? 'Mensaje de prueba' });
      }
    }
  }
  return list;
}

// Mismo criterio que app/src/intake/bandeja.ts: objeto sin prototipo y emails en minúsculas.
async function readDirectory(path: string): Promise<Directory> {
  const data = JSON.parse(await readFile(join(path, 'directory.json'), 'utf8')) as Record<string, unknown>;
  const directory: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, email] of Object.entries(data)) if (typeof email === 'string') directory[id] = email.trim().toLowerCase();
  return directory;
}

// Solo recibe un `archivo` que ya está en listarDemo.
export async function readDemoFile(path: string, file: string): Promise<{ messages: IncomingMessage[]; errors: ReadError[] }> {
  const [folder, name = ''] = file.split('/');
  try {
    const message = folder === 'email'
      ? await readEmail(name, await readFile(join(path, file)))
      : readChat(name, await readFile(join(path, file), 'utf8'), await readDirectory(path));
    return { messages: [message], errors: [] };
  } catch (e) {
    if (!(e instanceof ReadFailure)) throw e;
    return { messages: [], errors: [{ file, reason: e.reason }] };
  }
}

export async function readAllDemo(path: string): Promise<{ messages: IncomingMessage[]; errors: ReadError[] }> {
  const { messages, errors } = await readInbox(path);
  return { messages, errors };
}

// Los lectores del Intake solo guardan el hash de cada adjunto. Para que quien toma el pedido pueda bajarlo,
// el simulador relee los archivos de la demo y guarda los bytes por SHA-256 (el mismo hash que calcula el Intake).
export async function attachmentBytes(path: string, files: readonly string[]): Promise<Map<string, Uint8Array>> {
  const bytes = new Map<string, Uint8Array>();
  const save = (b: Uint8Array): void => { bytes.set(createHash('sha256').update(b).digest('hex'), b); };
  for (const file of files) {
    try {
      const raw = await readFile(join(path, file));
      if (file.startsWith('email/')) {
        for (const b of await emailAttachmentBytes(raw)) save(b);
      } else {
        const { attachments } = JSON.parse(raw.toString('utf8')) as { attachments?: { contentBase64?: unknown }[] };
        for (const a of attachments ?? []) if (typeof a.contentBase64 === 'string') save(Uint8Array.from(Buffer.from(a.contentBase64, 'base64')));
      }
    } catch {
      // Un archivo ilegible ya lo reporta el Intake como error de lectura.
    }
  }
  return bytes;
}
