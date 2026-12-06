import type { Asociacion, ConsultasAsociacion, MensajeEntrante } from './tipos.ts';
import { UMBRAL_FUSION, UMBRAL_REVISION, candidatoDe, confianzaDuplicado, cotaConfianza } from './similitud.ts';

// Tiene `g`: usar solo con matchAll (no deja lastIndex sucio).
export const PATRON_ID = /\bP-\d{4}\b/gi;

export function asociar(m: MensajeEntrante, q: ConsultasAsociacion): Asociacion {
  // 1. Hilo: no exige que el remitente sea solicitante (CA-14a).
  const hilo = q.pedidoDeHilo(m.hiloOrigen);
  if (hilo !== undefined) return { clase: 'existente', pedidoId: hilo, motivo: 'hilo', confianza: 1 };
  // 2. ID en asunto o texto: exige ser solicitante (CA-13, CA-14b).
  for (const texto of [m.asunto ?? '', m.cuerpo]) {
    for (const [id] of texto.toUpperCase().matchAll(PATRON_ID)) {
      const p = q.pedido(id);
      if (p && p.solicitantes.includes(m.remitente)) {
        return { clase: 'existente', pedidoId: p.id, motivo: 'id_en_asunto', confianza: 1 };
      }
    }
  }
  // 3. Duplicado, contra todos los pedidos sin importar la fecha: gana el mayor; en empate, el creado antes.
  const c = candidatoDe(m);
  let mejor: string | undefined;
  let conf = 0;
  for (const x of q.parecidos(c.palabras, c.hashes)) {
    // Si ni en el mejor caso supera al actual, no hace falta leer el pedido.
    if (cotaConfianza(x.jaccard, x.adjunto) <= conf) continue;
    const p = q.pedido(x.pedidoId);
    if (p === undefined) continue;
    const comparable = p.campos.contraparte === undefined ? { tipo: p.tipo } : { tipo: p.tipo, contraparte: p.campos.contraparte };
    const v = confianzaDuplicado(c, comparable, x.jaccard, x.adjunto);
    if (v > conf) { conf = v; mejor = p.id; }
  }
  if (mejor && conf >= UMBRAL_FUSION) {
    return { clase: 'existente', pedidoId: mejor, motivo: 'duplicado', confianza: conf };
  }
  if (mejor && conf >= UMBRAL_REVISION) {
    return { clase: 'nuevo', posibleDuplicado: { candidato: mejor, confianza: conf } };
  }
  return { clase: 'nuevo' };
}
