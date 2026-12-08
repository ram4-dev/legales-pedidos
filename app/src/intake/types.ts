import type { IntakeAction, Channel, IntakeStatus, MergeReason, FieldName, KnownType, RequestType } from '../contract/index.ts';
export type { Channel, RequestType, KnownType, IntakeStatus, MergeReason, FieldName } from '../contract/index.ts';
export type AuditAction = IntakeAction;
export type ExtractableField = 'counterparty' | 'purpose' | 'service_scope' | 'term';
export type Fields = Partial<Record<ExtractableField, string>>;

export interface Attachment { name: string; mimeType: string; sha256: string; bytes: number }

export interface IncomingMessage {
  channel: Channel;
  sourceId: string;          // correo: Message-ID sin <>; chat: 'chat:<id>'
  sourceThread: string[];      // correo: In-Reply-To + References sin <>; chat: ['chat:<hilo>'] o []
  sender: string;         // email en minúsculas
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
  messages: string[];        // idOrigen, en orden de llegada; [0] es el origen
  attachments: Attachment[];       // sin repetir sha256
}

export interface Merge { requestId: string; sourceId: string; reason: MergeReason; confidence: number }
export interface PossibleDuplicate { requestId: string; candidate: string; sourceId: string; confidence: number }
export interface Referral { requestId: string; type: KnownType; at: string }

// Lista cerrada de claves (CA-21): no hay forma de meter cuerpo, asunto ni adjuntos por tipos.
export interface EventDetail {
  sourceId?: string; channel?: Channel; reason?: MergeReason; confidence?: number;
  fields?: FieldName[]; requester?: string; candidate?: string; type?: RequestType;
  // Claves de contenido prohibidas con never: cierra el hueco de asignar una variable o spread de MensajeEntrante.
  body?: never; subject?: never; attachments?: never;
}
export interface AuditEvent { at: string; actor: 'intake'; requestId: string; action: AuditAction; detail: EventDetail }

export type ReadErrorReason =
  | 'invalid_eml' | 'no_sender' | 'no_date'
  | 'invalid_json' | 'missing_field' | 'unknown_author';
export interface ReadError { file: string; reason: ReadErrorReason }   // archivo: 'correo/m01.eml'

export type Directory = Readonly<Record<string, string>>;

export interface IntakeResult {
  requests: Request[];
  merges: Merge[];
  possibleDuplicates: PossibleDuplicate[];
  referrals: Referral[];
  events: AuditEvent[];
}

// Asociación (asociar.ts): lo que asociar le pregunta a la base, sin cargar todos los pedidos.
export interface Similar {
  requestId: string;
  jaccard: number;     // el mayor Jaccard de palabras contra los mensajes del pedido
  attachment: boolean;    // el pedido tiene algún adjunto con el mismo sha256
}
export interface AssociationQueries {
  // El pedido creado antes entre los que tienen alguno de esos mensajes.
  threadRequest(ids: readonly string[]): string | undefined;
  request(id: string): Request | undefined;
  // Pedidos con alguna palabra o algún adjunto en común, en orden de creación.
  similar(words: ReadonlySet<string>, hashes: ReadonlySet<string>): Similar[];
}
export type Association =
  | { kind: 'existing'; requestId: string; reason: MergeReason; confidence: number }
  | { kind: 'fresh'; possibleDuplicate?: { candidate: string; confidence: number } };

// Esperado y evaluación (evaluar.ts)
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
export interface Difference { source: string; requestId?: string; problem: string }  // solo IDs, tipos, estados, nombres de campos y emails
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
