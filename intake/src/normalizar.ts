import type { MensajeEntrante } from './tipos.ts';

export const STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'al', 'ante', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'lo', 'los', 'para', 'por',
  'que', 'se', 'un', 'una', 'y', 'o', 'hola', 'buenas', 'buen', 'dia', 'gracias', 'saludos',
  'necesito', 'necesitamos', 'favor', 'me', 'nos', 'les', 'es', 'su', 'sus', 'mi', 'este',
  'esta', 'hay', 'como', 'pero', 'ya', 'tambien', 'porfa', 'quiero', 'queremos',
]);

const SUFIJOS_SOCIETARIOS: ReadonlySet<string> = new Set(['sa', 'srl', 'sas']);

const CITA = /^[ \t]*>/;
const CORTES: readonly RegExp[] = [
  /^--\s*$/,
  /^El .+ escribi[oó]:\s*$/,
  /^On .+ wrote:\s*$/,
  /^-{2,}\s*(Mensaje original|Original Message)/i,
];

export function limpiarCuerpo(texto: string): string {
  const resultado: string[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    if (CORTES.some((corte) => corte.test(linea))) break;
    if (CITA.test(linea)) continue;
    resultado.push(linea);
  }
  return resultado.join('\n');
}

export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function palabras(texto: string): Set<string> {
  const resultado = new Set<string>();
  for (const palabra of normalizarTexto(texto).split(' ')) {
    if (palabra.length >= 3 && !STOPWORDS.has(palabra)) resultado.add(palabra);
  }
  return resultado;
}

export function textoDe(m: MensajeEntrante): string {
  return `${m.asunto ?? ''}\n${limpiarCuerpo(m.cuerpo)}`;
}

export function tokensContraparte(nombre: string): string[] {
  const tokens = normalizarTexto(nombre)
    .split(' ')
    .filter((t) => t.length > 1 && !SUFIJOS_SOCIETARIOS.has(t));
  return [...new Set(tokens)];
}

export function mismaContraparte(a: string, b: string): boolean {
  const ta = new Set(tokensContraparte(a));
  const tb = new Set(tokensContraparte(b));
  if (ta.size === 0 || tb.size === 0) return false;
  const [chico, grande] = tb.size < ta.size ? [tb, ta] : [ta, tb];
  for (const t of chico) {
    if (!grande.has(t)) return false;
  }
  return true;
}
