import PostalMime from 'postal-mime';
import type { Email } from 'postal-mime';
import type { Attachment, IncomingMessage, ReadErrorReason } from '../types.ts';
import { toAttachment } from './attachment.ts';

// El mensaje es solo el motivo: nunca lleva contenido del archivo (05 §6).
export class ReadFailure extends Error {
  reason: ReadErrorReason;

  constructor(reason: ReadErrorReason) {
    super(reason);
    this.name = 'ReadFailure';
    this.reason = reason;
  }
}

// Separa por espacios o comas (el header puede traer varios IDs), quita <> y vacíos.
function idTokens(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,]+/)
    .map((t) => t.replace(/[<>]/g, ''))
    .filter((t) => t !== '');
}

function aBytes(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (typeof content === 'string') return Uint8Array.from(Buffer.from(content));
  return new Uint8Array(content);
}

// Los bytes de cada adjunto, en el orden del correo. El Intake no los guarda (solo el hash);
// el simulador del front los usa para que quien toma el pedido pueda bajarlos.
export async function emailAttachmentBytes(content: Uint8Array | string): Promise<Uint8Array[]> {
  return (await PostalMime.parse(content)).attachments.map((a) => aBytes(a.content));
}

export async function readEmail(file: string, content: Uint8Array | string): Promise<IncomingMessage> {
  let email: Email;
  try {
    email = await PostalMime.parse(content);
  } catch {
    throw new ReadFailure('invalid_eml');
  }

  const sender = (email.from?.address ?? '').trim().toLowerCase();
  if (!sender.includes('@')) throw new ReadFailure('no_sender');

  const date = email.date === undefined ? new Date(Number.NaN) : new Date(email.date);
  if (Number.isNaN(date.getTime())) throw new ReadFailure('no_date');

  const ownId = (email.messageId ?? '').replace(/[<>\s]/g, '');
  const sourceThread = [...new Set([...idTokens(email.inReplyTo), ...idTokens(email.references)])];
  const attachments: Attachment[] = email.attachments.map((a) =>
    toAttachment(a.filename ?? undefined, a.mimeType, aBytes(a.content)),
  );

  const subject = (email.subject ?? '').trim();
  return {
    channel: 'email',
    sourceId: ownId === '' ? `eml:${file}` : ownId,
    sourceThread,
    sender,
    receivedAt: date.toISOString(),
    ...(subject === '' ? {} : { subject }),
    body: email.text ?? '',
    attachments,
  };
}
