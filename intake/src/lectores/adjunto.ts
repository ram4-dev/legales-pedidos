import { createHash } from 'node:crypto';
import type { Adjunto } from '../tipos.ts';

const MAX_NOMBRE = 120;

// Deja solo el último segmento de la ruta, sin caracteres de control, para que el nombre sea inofensivo.
export function sanearNombre(nombre: string | undefined): string {
  const ultimo = (nombre ?? '').split(/[/\\]/).pop() ?? '';
  const limpio = ultimo.replace(/\p{Cc}/gu, '').trim().slice(0, MAX_NOMBRE).trim();
  return limpio === '' ? 'adjunto' : limpio;
}

// Solo guarda metadatos y hash: el contenido se descarta.
export function aAdjunto(nombre: string | undefined, tipoMime: string | undefined, bytes: Uint8Array): Adjunto {
  const tipo = (tipoMime ?? '').trim();
  return {
    nombre: sanearNombre(nombre),
    tipoMime: tipo === '' ? 'application/octet-stream' : tipo,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  };
}
