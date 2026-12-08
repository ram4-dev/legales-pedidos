import type { IntakeAction, Channel, IntakeStatus, MergeReason, FieldName, KnownType, RequestType } from '../contract/index.ts';
export type { Channel, RequestType, KnownType, IntakeStatus, MergeReason, FieldName } from '../contract/index.ts';
export type AuditAction = IntakeAction;
export type ExtractableField = 'counterparty' | 'purpose' | 'service_scope' | 'term';
export type Fields = Partial<Record<ExtractableField, string>>;

export interface Attachment { name: string; mimeType: string; sha256: string; bytes: number }

export interface IncomingMessage {
  channel: Channel;
  sourceId: string;          // email: Message-ID without <>; chat: 'chat:<id>'
  sourceThread: string[];      // email: In-Reply-To + References without <>; chat: ['chat:<thread>'] or []
  sender: string;         // lowercase email
  receivedAt: string;        // ISO 8601 UTC (toISOString)
  subject?: string;
  body: string;
  attachments: Attachment[];
}

export interface Request {
  id: string;                // 'P-0001'
  type: RequestType;
  requesters: string[];
  status: IntakeStatus;
  fields: Fields;
  missing: FieldName[];
  messages: string[];        // sourceId, in arrival order; [0] is the source
  attachments: Attachment[];       // no repeated sha256
}

export interface Merge { requestId: string; sourceId: string; reason: MergeReason; confidence: number }
export interface PossibleDuplicate { requestId: string; candidate: string; sourceId: string; confidence: number }
export interface Referral { requestId: string; type: KnownType; at: string }

// Closed list of keys (CA-21): the types leave no way to put in body, subject or attachments.
export interface EventDetail {
  sourceId?: string; channel?: Channel; reason?: MergeReason; confidence?: number;
  fields?: FieldName[]; requester?: string; candidate?: string; type?: RequestType;
  // Content keys forbidden with never: closes the gap of assigning a variable or spread of IncomingMessage.
  body?: never; subject?: never; attachments?: never;
}
export interface AuditEvent { at: string; actor: 'intake'; requestId: string; action: AuditAction; detail: EventDetail }

export type ReadErrorReason =
  | 'invalid_eml' | 'no_sender' | 'no_date'
  | 'invalid_json' | 'missing_field' | 'unknown_author';
export interface ReadError { file: string; reason: ReadErrorReason }   // file: 'email/m01.eml'

export type Directory = Readonly<Record<string, string>>;

export interface IntakeResult {
  requests: Request[];
  merges: Merge[];
  possibleDuplicates: PossibleDuplicate[];
  referrals: Referral[];
  events: AuditEvent[];
}

// Association (associate.ts): what associate asks the database, without loading every request.
export interface Similar {
  requestId: string;
  jaccard: number;     // the highest word Jaccard against the request's messages
  attachment: boolean;    // the request has some attachment with the same sha256
}
export interface AssociationQueries {
  // The earliest created request among those holding one of these messages.
  threadRequest(ids: readonly string[]): string | undefined;
  request(id: string): Request | undefined;
  // Requests that share some word or attachment, in creation order.
  similar(words: ReadonlySet<string>, hashes: ReadonlySet<string>): Similar[];
}
export type Association =
  | { kind: 'existing'; requestId: string; reason: MergeReason; confidence: number }
  | { kind: 'fresh'; possibleDuplicate?: { candidate: string; confidence: number } };

// Expected and evaluation (evaluate.ts)
export interface Expected {
  requests: {
    messages: { sourceId: string; reason: 'source' | MergeReason }[];
    type: RequestType; status: IntakeStatus; requesters: string[];
    missingAtEntry: FieldName[]; missing: FieldName[];
  }[];
  possibleDuplicates: { sourceId: string; sourceCandidate: string }[];
  readErrors: ReadError[];
}
export interface Metric { vp: number; fp: number; fn: number; precision: number; recall: number }
export interface Difference { source: string; requestId?: string; problem: string }  // only IDs, types, statuses, field names and emails
export interface Evaluation {
  duplicates: Metric;
  possibleDuplicates: { expected: number; marked: number; match: number };
  missingAtEntry: Metric;
  requests: { expected: number; obtained: number; differences: Difference[] };
  readErrors: { expected: number; obtained: number; match: number };
}

export interface Report extends IntakeResult {
  readMessages: number;
  readErrors: ReadError[];
  evaluation: Evaluation | null;
}
