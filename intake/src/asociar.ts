import type { Asociacion, MensajeEntrante, VistaPedido } from './tipos.ts';
import { UMBRAL_FUSION, UMBRAL_REVISION, candidatoDe, confianzaDuplicado } from './similitud.ts';

// Tiene `g`: usar solo con matchAll (no deja lastIndex sucio).
export const PATRON_ID = /\bP-\d{4}\b/gi;

export function asociar(m: MensajeEntrante, pedidos: readonly VistaPedido[]): Asociacion {
  // 1. Hilo: no exige que el remitente sea solicitante (CA-14a).
  for (const p of pedidos) {
    if (p.mensajes.some((x) => m.hiloOrigen.includes(x.idOrigen))) {
      return { clase: 'existente', pedidoId: p.id, motivo: 'hilo', confianza: 1 };
    }
  }
  // 2. ID en asunto o texto: exige ser solicitante (CA-13, CA-14b).
  for (const texto of [m.asunto ?? '', m.cuerpo]) {
    for (const [id] of texto.toUpperCase().matchAll(PATRON_ID)) {
      const p = pedidos.find((q) => q.id === id);
      if (p && p.solicitantes.includes(m.remitente)) {
        return { clase: 'existente', pedidoId: p.id, motivo: 'id_en_asunto', confianza: 1 };
      }
    }
  }
  // 3. Duplicado: gana el mayor; en empate, el creado antes.
  const c = candidatoDe(m);
  let mejor: VistaPedido | undefined;
  let conf = 0;
  for (const p of pedidos) {
    const v = confianzaDuplicado(c, p);
    if (v > conf) { conf = v; mejor = p; }
  }
  if (mejor && conf >= UMBRAL_FUSION) {
    return { clase: 'existente', pedidoId: mejor.id, motivo: 'duplicado', confianza: conf };
  }
  if (mejor && conf >= UMBRAL_REVISION) {
    return { clase: 'nuevo', posibleDuplicado: { candidato: mejor.id, confianza: conf } };
  }
  return { clase: 'nuevo' };
}
