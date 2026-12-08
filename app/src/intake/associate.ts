import type { Association, AssociationQueries, IncomingMessage } from './types.ts';
import { MERGE_THRESHOLD, REVIEW_THRESHOLD, candidateOf, duplicateConfidence, confidenceBound } from './similarity.ts';

// Tiene `g`: usar solo con matchAll (no deja lastIndex sucio).
export const PATTERN_ID = /\bP-\d{4}\b/gi;

export function associate(m: IncomingMessage, q: AssociationQueries): Association {
  // 1. Hilo: no exige que el remitente sea solicitante (CA-14a).
  const thread = q.threadRequest(m.sourceThread);
  if (thread !== undefined) return { kind: 'existing', requestId: thread, reason: 'thread', confidence: 1 };
  // 2. ID en asunto o texto: exige ser solicitante (CA-13, CA-14b).
  for (const text of [m.subject ?? '', m.body]) {
    for (const [id] of text.toUpperCase().matchAll(PATTERN_ID)) {
      const p = q.request(id);
      if (p && p.requesters.includes(m.sender)) {
        return { kind: 'existing', requestId: p.id, reason: 'id_in_subject', confidence: 1 };
      }
    }
  }
  // 3. Duplicado, contra todos los pedidos sin importar la fecha: gana el mayor; en empate, el creado antes.
  const c = candidateOf(m);
  let best: string | undefined;
  let conf = 0;
  for (const x of q.similar(c.words, c.hashes)) {
    // Si ni en el mejor caso supera al actual, no hace falta leer el pedido.
    if (confidenceBound(x.jaccard, x.attachment) <= conf) continue;
    const p = q.request(x.requestId);
    if (p === undefined) continue;
    const comparable = p.fields.counterparty === undefined ? { type: p.type } : { type: p.type, counterparty: p.fields.counterparty };
    const v = duplicateConfidence(c, comparable, x.jaccard, x.attachment);
    if (v > conf) { conf = v; best = p.id; }
  }
  if (best && conf >= MERGE_THRESHOLD) {
    return { kind: 'existing', requestId: best, reason: 'duplicate', confidence: conf };
  }
  if (best && conf >= REVIEW_THRESHOLD) {
    return { kind: 'fresh', possibleDuplicate: { candidate: best, confidence: conf } };
  }
  return { kind: 'fresh' };
}
