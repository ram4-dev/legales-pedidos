import PostalMime from 'postal-mime';
import type { Email } from 'postal-mime';
import type { Attachment, IncomingMessage, ReadErrorReason } from '../types.ts';
import { toAttachment } from './attachment.ts';

// The message is only the reason: it never carries file content (05 §6).
export class ReadFailure extends Error {
  reason: ReadErrorReason;

  constructor(reason: ReadErrorReason) {
    super(reason);
    this.name = 'ReadFailure';
    this.reason = reason;
  }
}

// Splits on spaces or commas (the header may carry several IDs), drops <> and empty tokens.
function idTokens(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,]+/)
    .map((t) => t.replace(/[<>]/g, ''))
    .filter((t) => t !== '');
}

function toBytes(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (typeof content === 'string') return Uint8Array.from(Buffer.from(content));
  return new Uint8Array(content);
}

// The bytes of each attachment, in email order. The Intake does not keep them (only the hash);
// the front's simulator uses them so whoever takes the request can download them.
export async function emailAttachmentBytes(content: Uint8Array | string): Promise<Uint8Array[]> {
  return (await PostalMime.parse(content)).attachments.map((a) => toBytes(a.content));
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
    toAttachment(a.filename ?? undefined, a.mimeType, toBytes(a.content)),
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
