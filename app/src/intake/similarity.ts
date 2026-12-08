import type { IncomingMessage, RequestType } from './types.ts';
import { sameCounterparty, words, textOf } from './normalize.ts';
import { classify } from './classify.ts';
import { extractFields } from './extract.ts';

export const TEXT_WEIGHT = 0.5;
export const COUNTERPARTY_WEIGHT = 0.3;
export const ATTACHMENT_WEIGHT = 0.2;
export const MERGE_THRESHOLD = 0.5;
export const REVIEW_THRESHOLD = 0.35;

// La base solo devuelve pedidos con alguna palabra o adjunto en común. Sin ninguno de los dos,
// la confianza llega a lo sumo a PESO_CONTRAPARTE; si eso alcanzara la revisión, habría que comparar contra todos.
if (COUNTERPARTY_WEIGHT >= REVIEW_THRESHOLD) throw new Error('COUNTERPARTY_WEIGHT tiene que ser menor que REVIEW_THRESHOLD');

export interface Candidate {
  type: RequestType; counterparty?: string;
  words: ReadonlySet<string>; hashes: ReadonlySet<string>;
}
export interface Comparable { type: RequestType; counterparty?: string }

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let common = 0;
  for (const x of a) if (b.has(x)) common += 1;
  return common / (a.size + b.size - common);
}

export function candidateOf(m: IncomingMessage): Candidate {
  const t = textOf(m);
  const counterparty = extractFields(t).counterparty;
  const c: Candidate = {
    type: classify(t),
    words: words(t),
    hashes: new Set(m.attachments.map((a) => a.sha256)),
  };
  if (counterparty) c.counterparty = counterparty;
  return c;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

// La confianza más alta posible con ese texto y ese adjunto, antes de conocer el tipo y la contraparte del pedido.
export function confidenceBound(text: number, attachment: boolean): number {
  return round(Math.min(1, TEXT_WEIGHT * text + COUNTERPARTY_WEIGHT + ATTACHMENT_WEIGHT * (attachment ? 1 : 0)));
}

// texto: el mayor Jaccard contra los mensajes del pedido; adjunto: comparten algún sha256.
export function duplicateConfidence(c: Candidate, p: Comparable, text: number, attachment: boolean): number {
  if (c.type !== 'unknown' && p.type !== 'unknown' && c.type !== p.type) return 0;
  const both = c.counterparty !== undefined && p.counterparty !== undefined;
  if (both && !sameCounterparty(c.counterparty as string, p.counterparty as string)) return 0;
  const C = both ? 1 : 0;
  const H = attachment ? 1 : 0;
  return round(Math.min(1, TEXT_WEIGHT * text + COUNTERPARTY_WEIGHT * C + ATTACHMENT_WEIGHT * H));
}
