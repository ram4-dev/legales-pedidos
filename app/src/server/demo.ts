import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readInbox } from '../intake/inbox.ts';
import { readChat } from '../intake/readers/chat.ts';
import { ReadFailure, emailAttachmentBytes, readEmail } from '../intake/readers/email.ts';
import type { Directory, ReadError, IncomingMessage } from '../intake/types.ts';
import type { DemoFile } from './circuit.ts';

// What each file in app/src/intake/fixtures/demo-inbox tests (see its expected.json).
const CASES: Readonly<Record<string, string>> = {
  'email/m01.eml': 'Complete NDA (Laura)',
  'email/m02.eml': 'Complete supplier contract (Martín)',
  'email/m03.eml': 'Review with attachment (Diego)',
  'email/m04.eml': 'Incomplete supplier contract (Ana)',
  'email/m05.eml': 'Reply in the m04 thread that completes it',
  'email/m06.eml': 'Completes c04 by quoting its ID',
  'email/m07.eml': 'Possible duplicate of m01 (Diego)',
  'email/m08.eml': 'Complete NDA (Sofía)',
  'email/m09.eml': 'Review without attachment (Laura)',
  'email/m10.eml': 'Reply to m09 with the missing attachment',
  'email/m11.eml': 'Same request as m02, ten days later',
  'email/m12.eml': 'Mentions another person\'s ID: new request',
  'chat/c01.json': 'Duplicate of m01 by chat',
  'chat/c02.json': 'Same request as m02, from another person',
  'chat/c03.json': 'Duplicate of m03, with the same attachment',
  'chat/c04.json': 'Incomplete NDA by chat',
  'chat/c05.json': 'Request with no type (Laura)',
  'chat/c06.json': 'Reply in the c05 thread with the type',
  'chat/c07.json': 'Incomplete supplier contract by chat',
  'chat/c08.json': 'Author not in the directory: read error',
};

const FOLDERS: readonly (readonly [string, '.eml' | '.json', DemoFile['channel']])[] = [['email', '.eml', 'email'], ['chat', '.json', 'chat']];

// email/*.eml and chat/*.json, regular files only (lstat), sorted: email first.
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
        list.push({ file, channel, testCase: CASES[file] ?? 'Test message' });
      }
    }
  }
  return list;
}

// Same rule as app/src/intake/inbox.ts: an object with no prototype and lowercase emails.
async function readDirectory(path: string): Promise<Directory> {
  const data = JSON.parse(await readFile(join(path, 'directory.json'), 'utf8')) as Record<string, unknown>;
  const directory: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, email] of Object.entries(data)) if (typeof email === 'string') directory[id] = email.trim().toLowerCase();
  return directory;
}

// Only receives a `file` already listed by listDemo.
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

// The Intake readers only store each attachment's hash. So that whoever takes the request can download it,
// the simulator rereads the demo files and stores the bytes by SHA-256 (the same hash the Intake computes).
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
      // The Intake already reports an unreadable file as a read error.
    }
  }
  return bytes;
}
