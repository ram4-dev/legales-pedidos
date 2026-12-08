import type { KnownType, RequestType } from './types.ts';
import { normalizeText } from './normalize.ts';

// Señales sobre texto ya normalizado (sin acentos, minúsculas). Sin flags `g` ni `y`.
export const SIGNALS: Readonly<Record<KnownType, readonly RegExp[]>> = {
  nda: [/\bnda\b/, /confidencialidad/],
  supplier: [/\bproveedor/, /contrato de (servicio|suministro)/],
  document_review: [
    /\brevis(ar|ion|en)\b/,
    /\bnos (mando|mandaron|envio|enviaron|paso|pasaron)\b/,
  ],
};

const TYPES: readonly KnownType[] = ['nda', 'supplier', 'document_review'];

export function classify(text: string): RequestType {
  const normalized = normalizeText(text);
  let best: RequestType = 'unknown';
  let max = 0;
  let tie = false;
  for (const type of TYPES) {
    const score = SIGNALS[type].filter((signal) => signal.test(normalized)).length;
    if (score > max) {
      max = score;
      best = type;
      tie = false;
    } else if (score === max && score > 0) {
      tie = true;
    }
  }
  return max === 0 || tie ? 'unknown' : best;
}
