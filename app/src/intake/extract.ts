import type { ExtractableField, Fields } from './types.ts';
import { normalizeText } from './normalize.ts';

export const LABELS: Readonly<Record<ExtractableField, readonly string[]>> = {
  counterparty: ['contraparte', 'empresa', 'razon social', 'proveedor', 'cliente'],
  purpose: ['proposito', 'motivo', 'objetivo', 'para que'],
  service_scope: ['objeto', 'servicio', 'objeto del servicio'],
  term: ['plazo', 'duracion', 'vigencia'],
};

const FIELDS: readonly ExtractableField[] = ['counterparty', 'purpose', 'service_scope', 'term'];
const MAX_LABEL_VALUE = 200;
const MIN_PATTERN_VALUE = 8;

const PATTERNS: Readonly<Record<Exclude<ExtractableField, 'counterparty'>, RegExp>> = {
  purpose: /\bpara\s+([^.\n?!]{8,160})/iu,
  service_scope: /\b(?:servicio|suministro)\s+de\s+([^.,\n]{3,120})/iu,
  term: /\b(\d{1,3}\s*(?:d[ií]as|semanas|meses|años))\b/iu,
};

const TOKEN = /(?<![\p{L}\d])[A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*/gu;
const WITH_UPPERCASE = /\bcon[ \t]+(?=[A-ZÁÉÍÓÚÑ])/gu;
const SEPARATOR = /^[ \t]+$/;
const SUFFIXES: ReadonlySet<string> = new Set(['S.A.S.', 'S.R.L.', 'S.A.']);

interface Token { text: string; start: number; end: number }

function byLabel(text: string): Fields {
  const result: Fields = {};
  for (const line of text.split(/\r?\n/)) {
    const cut = line.indexOf(':');
    if (cut < 0) continue;
    const label = normalizeText(line.slice(0, cut));
    const value = line.slice(cut + 1).trim().slice(0, MAX_LABEL_VALUE);
    if (value === '') continue;
    for (const field of FIELDS) {
      if (result[field] === undefined && LABELS[field].includes(label)) {
        result[field] = value;
      }
    }
  }
  return result;
}

function noTrailingDots(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '.') end -= 1;
  return value.slice(0, end);
}

// Corridas de tokens con mayúscula inicial separados solo por espacio o tab.
function runs(text: string): Token[][] {
  const result: Token[][] = [];
  let current: Token[] = [];
  let previous: Token | undefined;
  for (const m of text.matchAll(TOKEN)) {
    const token: Token = { text: m[0], start: m.index, end: m.index + m[0].length };
    const continuous = previous !== undefined
      && SEPARATOR.test(text.slice(previous.end, token.start))
      && !(previous.text.endsWith('.') && !SUFFIXES.has(previous.text));
    if (!continuous && current.length > 0) {
      result.push(current);
      current = [];
    }
    current.push(token);
    previous = token;
  }
  if (current.length > 0) result.push(current);
  return result;
}

function patternCounterparty(text: string): string | undefined {
  const list = runs(text);
  for (const run of list) {
    const suffix = run.findIndex((t, i) => i > 0 && SUFFIXES.has(t.text));
    const first = run[0];
    const last = run[suffix];
    if (suffix > 0 && first !== undefined && last !== undefined) {
      return text.slice(first.start, last.end);
    }
  }
  const starts = new Map<number, Token[]>();
  for (const run of list) {
    const first = run[0];
    if (first !== undefined) starts.set(first.start, run);
  }
  for (const m of text.matchAll(WITH_UPPERCASE)) {
    const run = starts.get(m.index + m[0].length);
    const first = run?.[0];
    const last = run?.[run.length - 1];
    if (first !== undefined && last !== undefined) {
      const value = noTrailingDots(text.slice(first.start, last.end));
      if (value !== '') return value;
    }
  }
  return undefined;
}

export function extractFields(text: string): Fields {
  const labeled = byLabel(text);
  const result: Fields = {};
  for (const field of FIELDS) {
    let value = labeled[field];
    if (value === undefined) {
      if (field === 'counterparty') {
        value = patternCounterparty(text)?.slice(0, MAX_LABEL_VALUE);
      } else {
        value = PATTERNS[field].exec(text)?.[1]?.trim();
        if (field === 'purpose' && value !== undefined && value.length < MIN_PATTERN_VALUE) value = undefined;
      }
    }
    if (value !== undefined && value !== '') result[field] = value;
  }
  return result;
}
