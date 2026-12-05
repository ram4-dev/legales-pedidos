import type { MensajeEntrante, TipoPedido, VistaPedido } from './tipos.ts';
import { mismaContraparte, palabras, textoDe } from './normalizar.ts';
import { clasificar } from './clasificar.ts';
import { extraerCampos } from './extraer.ts';

export const PESO_TEXTO = 0.5;
export const PESO_CONTRAPARTE = 0.3;
export const PESO_ADJUNTO = 0.2;
export const UMBRAL_FUSION = 0.5;
export const UMBRAL_REVISION = 0.35;
export const VENTANA_HORAS = 72;

export interface Candidato {
  recibidoEn: string; tipo: TipoPedido; contraparte?: string;
  palabras: ReadonlySet<string>; hashes: ReadonlySet<string>;
}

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
    recibidoEn: m.recibidoEn,
    tipo: clasificar(t),
    palabras: palabras(t),
    hashes: new Set(m.adjuntos.map((a) => a.sha256)),
  };
  if (contraparte) c.contraparte = contraparte;
  return c;
}

export function confianzaDuplicado(c: Candidato, p: VistaPedido): number {
  const t = Date.parse(c.recibidoEn);
  const dentro = p.mensajes.some((x) => Math.abs(t - Date.parse(x.recibidoEn)) <= VENTANA_HORAS * 3_600_000);
  if (!dentro) return 0;
  if (c.tipo !== 'desconocido' && p.tipo !== 'desconocido' && c.tipo !== p.tipo) return 0;
  const ambas = c.contraparte !== undefined && p.contraparte !== undefined;
  if (ambas && !mismaContraparte(c.contraparte as string, p.contraparte as string)) return 0;
  let J = 0;
  for (const x of p.mensajes) J = Math.max(J, jaccard(c.palabras, palabras(textoDe(x))));
  const C = ambas ? 1 : 0;
  let H = 0;
  for (const h of c.hashes) if (p.hashes.has(h)) { H = 1; break; }
  const v = Math.min(1, PESO_TEXTO * J + PESO_CONTRAPARTE * C + PESO_ADJUNTO * H);
  return Math.round(v * 1000) / 1000;
}
