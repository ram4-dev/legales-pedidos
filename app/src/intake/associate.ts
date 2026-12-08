import type { Association, AssociationQueries, IncomingMessage } from './types.ts';
import { MERGE_THRESHOLD, REVIEW_THRESHOLD, candidateOf, duplicateConfidence, confidenceBound } from './similarity.ts';

// Has `g`: use only with matchAll (it leaves no dirty lastIndex).
export const PATTERN_ID = /\bP-\d{4}\b/gi;

export function associate(m: IncomingMessage, q: AssociationQueries): Association {
  // 1. Thread: the sender does not need to be a requester (CA-14a).
  const thread = q.threadRequest(m.sourceThread);
  if (thread !== undefined) return { kind: 'existing', requestId: thread, reason: 'thread', confidence: 1 };
  // 2. ID in subject or body: the sender must be a requester (CA-13, CA-14b).
  for (const text of [m.subject ?? '', m.body]) {
    for (const [id] of text.toUpperCase().matchAll(PATTERN_ID)) {
      const p = q.request(id);
      if (p && p.requesters.includes(m.sender)) {
        return { kind: 'existing', requestId: p.id, reason: 'id_in_subject', confidence: 1 };
      }
    }
  }
  // 3. Duplicate, against all requests regardless of date: the highest wins; on a tie, the one created first.
  const c = candidateOf(m);
  let best: string | undefined;
  let conf = 0;
  for (const x of q.similar(c.words, c.hashes)) {
    // If even the best case cannot beat the current one, there is no need to read the request.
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
