import type { IncomingMessage } from './types.ts';

export const STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'al', 'ante', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'lo', 'los', 'para', 'por',
  'que', 'se', 'un', 'una', 'y', 'o', 'hola', 'buenas', 'buen', 'dia', 'gracias', 'saludos',
  'necesito', 'necesitamos', 'favor', 'me', 'nos', 'les', 'es', 'su', 'sus', 'mi', 'este',
  'esta', 'hay', 'como', 'pero', 'ya', 'tambien', 'porfa', 'quiero', 'queremos',
]);

const CORPORATE_SUFFIXES: ReadonlySet<string> = new Set(['sa', 'srl', 'sas']);

const QUOTE = /^[ \t]*>/;
const CUTS: readonly RegExp[] = [
  /^--\s*$/,
  /^El .+ escribi[oó]:\s*$/,
  /^On .+ wrote:\s*$/,
  /^-{2,}\s*(Mensaje original|Original Message)/i,
];

export function cleanBody(text: string): string {
  const result: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (CUTS.some((cut) => cut.test(line))) break;
    if (QUOTE.test(line)) continue;
    result.push(line);
  }
  return result.join('\n');
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function words(text: string): Set<string> {
  const result = new Set<string>();
  for (const word of normalizeText(text).split(' ')) {
    if (word.length >= 3 && !STOPWORDS.has(word)) result.add(word);
  }
  return result;
}

export function textOf(m: IncomingMessage): string {
  return `${m.subject ?? ''}\n${cleanBody(m.body)}`;
}

export function counterpartyTokens(name: string): string[] {
  const tokens = normalizeText(name)
    .split(' ')
    .filter((t) => t.length > 1 && !CORPORATE_SUFFIXES.has(t));
  return [...new Set(tokens)];
}

export function sameCounterparty(a: string, b: string): boolean {
  const ta = new Set(counterpartyTokens(a));
  const tb = new Set(counterpartyTokens(b));
  if (ta.size === 0 || tb.size === 0) return false;
  const [small, large] = tb.size < ta.size ? [tb, ta] : [ta, tb];
  for (const t of small) {
    if (!large.has(t)) return false;
  }
  return true;
}
