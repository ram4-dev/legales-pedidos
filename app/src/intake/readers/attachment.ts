import { createHash } from 'node:crypto';
import type { Attachment } from '../types.ts';

const MAX_NAME = 120;

// Keeps only the last path segment, without control characters, so the name is harmless.
export function sanitizeName(name: string | undefined): string {
  const last = (name ?? '').split(/[/\\]/).pop() ?? '';
  // toWellFormed: a lone surrogate would break encodeURIComponent on download.
  const noControl = last.toWellFormed().replace(/\p{Cc}/gu, '').trim();
  // Cuts by code points so a surrogate pair is never split.
  const clean = [...noControl].slice(0, MAX_NAME).join('').trim();
  return clean === '' || clean === '.' || clean === '..' ? 'attachment' : clean;
}

// Keeps only metadata and the hash: the content is discarded.
export function toAttachment(name: string | undefined, mimeType: string | undefined, bytes: Uint8Array): Attachment {
  const type = (mimeType ?? '').trim();
  return {
    name: sanitizeName(name),
    mimeType: type === '' ? 'application/octet-stream' : type,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  };
}
