import { createHash } from 'node:crypto';
import type { Attachment } from '../types.ts';

const MAX_NAME = 120;

// Deja solo el último segmento de la ruta, sin caracteres de control, para que el nombre sea inofensivo.
export function sanitizeName(name: string | undefined): string {
  const last = (name ?? '').split(/[/\\]/).pop() ?? '';
  // toWellFormed: un surrogate suelto rompería encodeURIComponent al descargar.
  const noControl = last.toWellFormed().replace(/\p{Cc}/gu, '').trim();
  // Corta por code points para no partir un par surrogate.
  const clean = [...noControl].slice(0, MAX_NAME).join('').trim();
  return clean === '' || clean === '.' || clean === '..' ? 'attachment' : clean;
}

// Solo guarda metadatos y hash: el contenido se descarta.
export function toAttachment(name: string | undefined, mimeType: string | undefined, bytes: Uint8Array): Attachment {
  const type = (mimeType ?? '').trim();
  return {
    name: sanitizeName(name),
    mimeType: type === '' ? 'application/octet-stream' : type,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  };
}
