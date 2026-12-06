import type { MensajeEntrante, TipoPedido } from './tipos.ts';
import { mismaContraparte, palabras, textoDe } from './normalizar.ts';
import { clasificar } from './clasificar.ts';
import { extraerCampos } from './extraer.ts';

export const PESO_TEXTO = 0.5;
export const PESO_CONTRAPARTE = 0.3;
export const PESO_ADJUNTO = 0.2;
export const UMBRAL_FUSION = 0.5;
export const UMBRAL_REVISION = 0.35;

// La base solo devuelve pedidos con alguna palabra o adjunto en común. Sin ninguno de los dos,
// la confianza llega a lo sumo a PESO_CONTRAPARTE; si eso alcanzara la revisión, habría que comparar contra todos.
if (PESO_CONTRAPARTE >= UMBRAL_REVISION) throw new Error('PESO_CONTRAPARTE tiene que ser menor que UMBRAL_REVISION');

export interface Candidato {
  tipo: TipoPedido; contraparte?: string;
  palabras: ReadonlySet<string>; hashes: ReadonlySet<string>;
}
export interface Comparable { tipo: TipoPedido; contraparte?: string }

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let comunes = 0;
  for (const x of a) if (b.has(x)) comunes += 1;
  return comunes / (a.size + b.size - comunes);
}

export function candidatoDe(m: MensajeEntrante): Candidato {
  const t = textoDe(m);
  const contraparte = extraerCampos(t).contraparte;
  const c: Candidato = {
    tipo: clasificar(t),
    palabras: palabras(t),
    hashes: new Set(m.adjuntos.map((a) => a.sha256)),
  };
  if (contraparte) c.contraparte = contraparte;
  return c;
}

const redondear = (v: number) => Math.round(v * 1000) / 1000;

// La confianza más alta posible con ese texto y ese adjunto, antes de conocer el tipo y la contraparte del pedido.
export function cotaConfianza(texto: number, adjunto: boolean): number {
  return redondear(Math.min(1, PESO_TEXTO * texto + PESO_CONTRAPARTE + PESO_ADJUNTO * (adjunto ? 1 : 0)));
}

// texto: el mayor Jaccard contra los mensajes del pedido; adjunto: comparten algún sha256.
export function confianzaDuplicado(c: Candidato, p: Comparable, texto: number, adjunto: boolean): number {
  if (c.tipo !== 'desconocido' && p.tipo !== 'desconocido' && c.tipo !== p.tipo) return 0;
  const ambas = c.contraparte !== undefined && p.contraparte !== undefined;
  if (ambas && !mismaContraparte(c.contraparte as string, p.contraparte as string)) return 0;
  const C = ambas ? 1 : 0;
  const H = adjunto ? 1 : 0;
  return redondear(Math.min(1, PESO_TEXTO * texto + PESO_CONTRAPARTE * C + PESO_ADJUNTO * H));
}
