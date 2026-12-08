import type { IncomingMessage, RequestType } from './types.ts';
import { sameCounterparty, words, textOf } from './normalize.ts';
import { classify } from './classify.ts';
import { extractFields } from './extract.ts';

export const TEXT_WEIGHT = 0.5;
export const COUNTERPARTY_WEIGHT = 0.3;
export const ATTACHMENT_WEIGHT = 0.2;
export const MERGE_THRESHOLD = 0.5;
export const REVIEW_THRESHOLD = 0.35;

// The database only returns requests that share some word or attachment. With neither,
// confidence reaches at most COUNTERPARTY_WEIGHT; if that reached review, we would have to compare against all.
if (COUNTERPARTY_WEIGHT >= REVIEW_THRESHOLD) throw new Error('COUNTERPARTY_WEIGHT must be lower than REVIEW_THRESHOLD');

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

// The highest possible confidence for that text and attachment, before knowing the request's type and counterparty.
export function confidenceBound(text: number, attachment: boolean): number {
  return round(Math.min(1, TEXT_WEIGHT * text + COUNTERPARTY_WEIGHT + ATTACHMENT_WEIGHT * (attachment ? 1 : 0)));
}

// text: the highest Jaccard against the request's messages; attachment: they share some sha256.
export function duplicateConfidence(c: Candidate, p: Comparable, text: number, attachment: boolean): number {
  if (c.type !== 'unknown' && p.type !== 'unknown' && c.type !== p.type) return 0;
  const both = c.counterparty !== undefined && p.counterparty !== undefined;
  if (both && !sameCounterparty(c.counterparty as string, p.counterparty as string)) return 0;
  const C = both ? 1 : 0;
  const H = attachment ? 1 : 0;
  return round(Math.min(1, TEXT_WEIGHT * text + COUNTERPARTY_WEIGHT * C + ATTACHMENT_WEIGHT * H));
}
