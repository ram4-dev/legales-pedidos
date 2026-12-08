import type { Attachment, Directory, IncomingMessage } from '../types.ts';
import { toAttachment } from './attachment.ts';
import { ReadFailure } from './email.ts';

type Object = Record<string, unknown>;

function isObject(value: unknown): value is Object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function missing(): ReadFailure {
  return new ReadFailure('missing_field');
}

function readAttachment(value: unknown): Attachment {
  if (!isObject(value)) throw missing();
  const { name, mimeType, contentBase64 } = value;
  if (typeof name !== 'string' || typeof contentBase64 !== 'string') throw missing();
  if (mimeType !== undefined && typeof mimeType !== 'string') throw missing();
  return toAttachment(name, mimeType, Uint8Array.from(Buffer.from(contentBase64, 'base64')));
}

export function readChat(_file: string, json: string, directory: Directory): IncomingMessage {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new ReadFailure('invalid_json');
  }
  if (!isObject(data)) throw new ReadFailure('invalid_json');

  const { id, author, date, text, thread, attachments } = data;
  if (typeof id !== 'string' || id === '') throw missing();
  if (typeof author !== 'string') throw missing();
  if (typeof date !== 'string' || Number.isNaN(new Date(date).getTime())) throw missing();
  if (typeof text !== 'string') throw missing();
  if (thread !== undefined && thread !== null && typeof thread !== 'string') throw missing();
  if (attachments !== undefined && !Array.isArray(attachments)) throw missing();

  const list = (attachments ?? []).map(readAttachment);

  // hasOwn: an author like "constructor" must not resolve through inherited properties.
  const sender = Object.hasOwn(directory, author) ? directory[author] : undefined;
  if (sender === undefined) throw new ReadFailure('unknown_author');

  return {
    channel: 'chat',
    sourceId: `chat:${id}`,
    sourceThread: thread === undefined || thread === null || thread === '' ? [] : [`chat:${thread}`],
    sender: sender.toLowerCase(),
    receivedAt: new Date(date).toISOString(),
    body: text,
    attachments: list,
  };
}
