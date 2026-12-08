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

// Lo que el Intake necesita de la base. La implementación es SQL (base.ts): nada se carga entero en memoria.
export interface Lists {
  merges: Merge; possibleDuplicates: PossibleDuplicate; referrals: Referral; events: AuditEvent;
}
export interface Repo extends AssociationQueries {
  messageExists(sourceId: string): boolean;
  saveMessage(m: IncomingMessage, requestId: string): void;
  messagesOf(requestId: string): IncomingMessage[];   // en orden de llegada
  saveRequest(p: Request): void;                     // crea o reemplaza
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

// Emite pedido_incompleto. El pedido de datos al solicitante (texto y canal) lo arma Notificaciones a partir de ese hecho.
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
  // 1. Asociar el mensaje.
  const attachmentCountBefore = request.attachments.length;
  request.messages.push(m.sourceId);
  request.attachments.push(...noRepeat(m.attachments, request.attachments));
  r.add('merges', { requestId: request.id, sourceId: m.sourceId, reason, confidence });
  emit(r, m, request.id, 'message_associated', { sourceId: m.sourceId, channel: m.channel, requester: m.sender, reason, confidence });
  // 2. Sumar al remitente si no era solicitante (hilo o duplicado).
  if (!request.requesters.includes(m.sender)) {
    request.requesters.push(m.sender);
    emit(r, m, request.id, 'requester_added', { requester: m.sender, reason, confidence });
  }
  // 3. Reclasificar solo si es desconocido.
  const before = [...request.missing];
  let beforeForCompleted: FieldName[] = before;
  if (request.type === 'unknown') {
    const fresh = classify(r.messagesOf(request.id).map(textOf).join('\n'));
    if (fresh !== 'unknown') {
      // Los faltantes del tipo recién fijado, con los datos que había antes de este mensaje.
      beforeForCompleted = [...before, ...missingFields(fresh, request.fields, attachmentCountBefore)];
      request.type = fresh;
    }
  }
  // 4. Campos nuevos, sin pisar.
  const extracted = extractFields(textOf(m));
  for (const k of Object.keys(extracted) as ExtractableField[]) {
    const value = extracted[k];
    if (value !== undefined && request.fields[k] === undefined) (request.fields as Fields)[k] = value;
  }
  // 5. Revalidar.
  request.missing = missingFields(request.type, request.fields, request.attachments.length);
  const completed = beforeForCompleted.filter((f, i, a) => a.indexOf(f) === i && !request.missing.includes(f));
  if (completed.length > 0) emit(r, m, request.id, 'data_completed', { sourceId: m.sourceId, reason, fields: completed });
  // 6. Estado, derivación y avisos.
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

// Procesa una tanda contra lo que ya está en la base. Cada mensaje ve lo que dejaron los anteriores de la misma tanda.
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

// La bandeja de demo usa el mismo motor, con una base en memoria que se descarta al terminar.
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
