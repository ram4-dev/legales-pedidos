import type { ContentField, RequestDetail, IntakeStatus, Missing, RequestSummary, ManagerRequest, DocumentRepository, RequestType } from '../contract/index.ts';

// MOCK. By design, the Manager is the single source of truth for a request: it answers «how is P-0004 doing?»,
// with its status, data and attachments, from the moment the request is created (also while it is incomplete).
// The Intake hands it every request it creates or changes (`receive`), and the Manager keeps a copy: nobody
// asks the Intake. This in-memory registry is the mock of that part of the Manager; the work state
// (track, assignee, what is missing once routed) stays in the Manager in memory.ts and is merged here.

export interface Attachment { readonly name: string; readonly mimeType: string; readonly sha256: string; readonly bytes: number }

// What the Intake hands over for a request. Declared here, without importing from the Intake: the Manager depends only on the contract.
export interface RequestData {
  readonly id: string;
  readonly type: RequestType;
  readonly requesters: readonly string[];
  readonly status: IntakeStatus;
  readonly fields: Readonly<Partial<Record<ContentField, string>>>;
  readonly missing: readonly Missing[];
  readonly messages: readonly string[];         // sourceId, in order of arrival
  readonly attachments: readonly Attachment[];
}

export interface RecordedRequest {
  readonly id: string;
  readonly type: RequestType;
  readonly summary: RequestSummary;
  readonly referred: boolean;                   // false: incomplete, has not gone through Triage yet
  readonly lastMessage: string | undefined;   // sourceId of the request's last message
}

export interface RequestQuery {
  request(id: string): Promise<RecordedRequest | undefined>;
  requests(): Promise<readonly RecordedRequest[]>;            // in order of creation
  detail(id: string): Promise<RequestDetail | undefined>;    // content and attachments: only for whoever permissions authorizes
  attachment(id: string, index: number): Promise<Attachment | undefined>;   // by position: the same as detail().attachments
}

export interface RequestLog extends RequestQuery {
  receive(d: RequestData): void;   // creates or replaces the copy; the order is that of the first handover
}

function summary(d: RequestData, g: ManagerRequest | undefined): RequestSummary {
  if (g === undefined) return { id: d.id, status: d.status, assignee: null, missing: [...d.missing], requesters: [...d.requesters] };
  return { id: d.id, status: g.status, assignee: 'assignee' in g ? g.assignee : null, missing: g.missing, requesters: [...d.requesters] };
}

export function createMockLog(
  manager: { request(id: string): Promise<ManagerRequest | undefined> },
  repo: Pick<DocumentRepository, 'history'>,
): RequestLog {
  const data = new Map<string, RequestData>();
  const recorded = async (d: RequestData): Promise<RecordedRequest> => {
    const g = await manager.request(d.id);
    return { id: d.id, type: d.type, summary: summary(d, g), referred: g !== undefined, lastMessage: d.messages.at(-1) };
  };
  return {
    receive: (d) => { data.set(d.id, structuredClone(d)); },
    request: async (id) => { const d = data.get(id); return d === undefined ? undefined : recorded(d); },
    requests: async () => {
      const r: RecordedRequest[] = [];
      for (const d of data.values()) r.push(await recorded(d));
      return r;
    },
    detail: async (id) => {
      const d = data.get(id);
      if (d === undefined) return undefined;
      return {
        content: { fields: { ...d.fields }, versions: await repo.history(id) },
        attachments: d.attachments.map(({ name, mimeType, bytes }) => ({ name, mimeType, bytes })),
      };
    },
    attachment: async (id, index) => { const a = data.get(id)?.attachments[index]; return a === undefined ? undefined : { ...a }; },
  };
}
