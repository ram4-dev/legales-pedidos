import type {
  AuditAction, Attachment, Fields, ExtractableField, EventDetail, Referral, AuditEvent,
  AssociationQueries, Merge, IncomingMessage, MergeReason, FieldName, Request, PossibleDuplicate,
  IntakeResult, KnownType,
} from './types.ts';
import { textOf } from './normalize.ts';
import { classify } from './classify.ts';
import { extractFields } from './extract.ts';
import { missingFields } from './validate.ts';
import { associate } from './associate.ts';
import { openBaseInMemory, readResult, RepoSqlite } from './base.ts';

// What the Intake needs from the database. The implementation is SQL (base.ts): nothing is loaded whole into memory.
export interface Lists {
  merges: Merge; possibleDuplicates: PossibleDuplicate; referrals: Referral; events: AuditEvent;
}
export interface Repo extends AssociationQueries {
  messageExists(sourceId: string): boolean;
  saveMessage(m: IncomingMessage, requestId: string): void;
  messagesOf(requestId: string): IncomingMessage[];   // in arrival order
  saveRequest(p: Request): void;                     // creates or replaces
  nextId(): string;
  wasReferred(requestId: string): boolean;
  add<K extends keyof Lists>(list: K, x: Lists[K]): void;
}

function compare(a: IncomingMessage, b: IncomingMessage): number {
  if (a.receivedAt !== b.receivedAt) return a.receivedAt < b.receivedAt ? -1 : 1;
  if (a.sourceId !== b.sourceId) return a.sourceId < b.sourceId ? -1 : 1;
  return 0;
}

function noRepeat(attachments: readonly Attachment[], previous: readonly Attachment[] = []): Attachment[] {
  const seen = new Set(previous.map((a) => a.sha256));
  const fresh: Attachment[] = [];
  for (const a of attachments) {
    if (seen.has(a.sha256)) continue;
    seen.add(a.sha256);
    fresh.push(a);
  }
  return fresh;
}

function emit(r: Repo, m: IncomingMessage, requestId: string, action: AuditAction, detail: EventDetail): void {
  r.add('events', { at: m.receivedAt, actor: 'intake', requestId, action, detail });
}

// Emits incomplete_request. Notifications builds the data request to the requester (text and channel) from that event.
function markIncomplete(r: Repo, m: IncomingMessage, p: Request): void {
  emit(r, m, p.id, 'incomplete_request', { fields: [...p.missing] });
}

function refer(r: Repo, m: IncomingMessage, p: Request): void {
  if (p.type === 'unknown' || r.wasReferred(p.id)) return;
  const type: KnownType = p.type;
  r.add('referrals', { requestId: p.id, type, at: m.receivedAt });
  emit(r, m, p.id, 'referred_to_triage', { type });
}

function createRequest(r: Repo, m: IncomingMessage, id: string, possible?: { candidate: string; confidence: number }): void {
  const text = textOf(m);
  const type = classify(text);
  const fields = extractFields(text);
  const attachments = noRepeat(m.attachments);
  const missing = missingFields(type, fields, attachments.length);
  const request: Request = {
    id, type, requesters: [m.sender],
    status: missing.length > 0 ? 'incomplete' : 'received',
    fields, missing, messages: [m.sourceId], attachments,
  };
  r.saveRequest(request);
  emit(r, m, request.id, 'request_created', { sourceId: m.sourceId, channel: m.channel, type, requester: m.sender });
  if (possible) {
    emit(r, m, request.id, 'possible_duplicate', { sourceId: m.sourceId, candidate: possible.candidate, confidence: possible.confidence });
    r.add('possibleDuplicates', { requestId: request.id, candidate: possible.candidate, sourceId: m.sourceId, confidence: possible.confidence });
  }
  if (missing.length > 0) markIncomplete(r, m, request);
  else refer(r, m, request);
}

function applyExisting(r: Repo, m: IncomingMessage, request: Request, reason: MergeReason, confidence: number): void {
  // 1. Associate the message.
  const attachmentCountBefore = request.attachments.length;
  request.messages.push(m.sourceId);
  request.attachments.push(...noRepeat(m.attachments, request.attachments));
  r.add('merges', { requestId: request.id, sourceId: m.sourceId, reason, confidence });
  emit(r, m, request.id, 'message_associated', { sourceId: m.sourceId, channel: m.channel, requester: m.sender, reason, confidence });
  // 2. Add the sender if they were not a requester (thread or duplicate).
  if (!request.requesters.includes(m.sender)) {
    request.requesters.push(m.sender);
    emit(r, m, request.id, 'requester_added', { requester: m.sender, reason, confidence });
  }
  // 3. Reclassify only if unknown.
  const before = [...request.missing];
  let beforeForCompleted: FieldName[] = before;
  if (request.type === 'unknown') {
    const fresh = classify(r.messagesOf(request.id).map(textOf).join('\n'));
    if (fresh !== 'unknown') {
      // The missing fields of the newly set type, with the data there was before this message.
      beforeForCompleted = [...before, ...missingFields(fresh, request.fields, attachmentCountBefore)];
      request.type = fresh;
    }
  }
  // 4. New fields, without overwriting.
  const extracted = extractFields(textOf(m));
  for (const k of Object.keys(extracted) as ExtractableField[]) {
    const value = extracted[k];
    if (value !== undefined && request.fields[k] === undefined) (request.fields as Fields)[k] = value;
  }
  // 5. Revalidate.
  request.missing = missingFields(request.type, request.fields, request.attachments.length);
  const completed = beforeForCompleted.filter((f, i, a) => a.indexOf(f) === i && !request.missing.includes(f));
  if (completed.length > 0) emit(r, m, request.id, 'data_completed', { sourceId: m.sourceId, reason, fields: completed });
  // 6. Status, referral and notices.
  if (request.missing.length === 0) {
    request.status = 'received';
    refer(r, m, request);
  } else {
    request.status = 'incomplete';
    if (before.join() !== request.missing.join()) markIncomplete(r, m, request);
  }
  r.saveRequest(request);
}

export type MessageStep =
  | { kind: 'processed'; sourceId: string; requestId: string }
  | { kind: 'already_processed'; sourceId: string };

// Processes a batch against what is already in the database. Each message sees what the earlier ones in the same batch left.
export function advance(r: Repo, messages: readonly IncomingMessage[]): MessageStep[] {
  const steps: MessageStep[] = [];
  for (const m of [...messages].sort(compare)) {
    if (r.messageExists(m.sourceId)) {
      steps.push({ kind: 'already_processed', sourceId: m.sourceId });
      continue;
    }
    const a = associate(m, r);
    if (a.kind === 'fresh') {
      const id = r.nextId();
      r.saveMessage(m, id);
      createRequest(r, m, id, a.possibleDuplicate);
      steps.push({ kind: 'processed', sourceId: m.sourceId, requestId: id });
    } else {
      const request = r.request(a.requestId);
      r.saveMessage(m, a.requestId);
      if (request) applyExisting(r, m, request, a.reason, a.confidence);
      steps.push({ kind: 'processed', sourceId: m.sourceId, requestId: a.requestId });
    }
  }
  return steps;
}

// The demo inbox uses the same engine, with an in-memory database that is discarded at the end.
export function processInbox(messages: readonly IncomingMessage[]): IntakeResult {
  const db = openBaseInMemory();
  try {
    db.exec('BEGIN');
    advance(new RepoSqlite(db), messages);
    db.exec('COMMIT');
    return readResult(db, ':memory:');
  } finally {
    db.close();
  }
}
