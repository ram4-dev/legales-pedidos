import type { ContentField, RequestDetail, IntakeStatus, Missing, RequestSummary, ManagerRequest, DocumentRepository, RequestType } from '../contract/index.ts';

// MOCK. Según el diseño, el Gestor es la fuente única de verdad del pedido: él responde «¿cómo está P-0004?»,
// con su estado, sus datos y sus adjuntos, desde que el pedido se crea (también mientras está incompleto).
// El Intake le entrega cada pedido que crea o cambia (`recibir`), y el Gestor guarda una copia: nadie le
// pregunta al Intake. Este registro en memoria es el mock de esa parte del Gestor; el estado de trabajo
// (ruta, responsable, qué falta una vez derivado) sigue en el Gestor de memoria.ts y se suma acá.

export interface Attachment { readonly name: string; readonly mimeType: string; readonly sha256: string; readonly bytes: number }

// Lo que el Intake entrega de un pedido. Se declara acá, sin importar del Intake: el Gestor solo depende del contrato.
export interface RequestData {
  readonly id: string;
  readonly type: RequestType;
  readonly requesters: readonly string[];
  readonly status: IntakeStatus;
  readonly fields: Readonly<Partial<Record<ContentField, string>>>;
  readonly missing: readonly Missing[];
  readonly messages: readonly string[];         // idOrigen, en orden de llegada
  readonly attachments: readonly Attachment[];
}

export interface RecordedRequest {
  readonly id: string;
  readonly type: RequestType;
  readonly summary: RequestSummary;
  readonly referred: boolean;                   // false: incompleto, todavía no pasó por Triage
  readonly lastMessage: string | undefined;   // idOrigen del último mensaje del pedido
}

export interface RequestQuery {
  request(id: string): Promise<RecordedRequest | undefined>;
  requests(): Promise<readonly RecordedRequest[]>;            // en orden de creación
  detail(id: string): Promise<RequestDetail | undefined>;    // contenido y adjuntos: solo para quien permisos autorice
  attachment(id: string, index: number): Promise<Attachment | undefined>;   // por posición: la misma que detalle().adjuntos
}

export interface RequestLog extends RequestQuery {
  receive(d: RequestData): void;   // crea o reemplaza la copia; el orden es el de la primera entrega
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
