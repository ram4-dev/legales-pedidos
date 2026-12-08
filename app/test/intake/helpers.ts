import type { AssociationQueries, IncomingMessage, Similar, Request, RequestType } from '../../src/intake/types.ts';
import { jaccard } from '../../src/intake/similarity.ts';
import { words, textOf } from '../../src/intake/normalize.ts';

let counter = 0;

export function message(partial: Partial<IncomingMessage> = {}): IncomingMessage {
  counter += 1;
  const defined = Object.fromEntries(Object.entries(partial).filter(([, v]) => v !== undefined));
  return {
    channel: 'email',
    sourceId: `msg-${counter}@empresa.test`,
    sourceThread: [],
    sender: 'laura.gomez@empresa.test',
    receivedAt: '2026-11-16T13:00:00.000Z',
    body: '',
    attachments: [],
    ...defined,
  };
}

// Arma un .eml con CRLF: cabeceras, línea en blanco y cuerpo.
export function eml(headers: string[], body: string): string {
  return [...headers, '', body, ''].join('\r\n');
}

// Un pedido armado a mano para probar las reglas de asociación sin base.
export interface RequestView {
  id: string; type: RequestType; requesters: readonly string[]; counterparty?: string;
  messages: readonly IncomingMessage[]; hashes: ReadonlySet<string>;
}

function requestOf(v: RequestView): Request {
  return {
    id: v.id, type: v.type, requesters: [...v.requesters], status: 'received',
    fields: v.counterparty === undefined ? {} : { counterparty: v.counterparty }, missing: [],
    messages: v.messages.map((m) => m.sourceId),
    attachments: [...v.hashes].map((sha256) => ({ name: 'a.pdf', mimeType: 'application/pdf', sha256, bytes: 1 })),
  };
}

// Mayor Jaccard contra los mensajes del pedido y si comparte adjunto: lo mismo que calcula la base por SQL.
export function similarOf(c: { words: ReadonlySet<string>; hashes: ReadonlySet<string> }, v: RequestView): Similar {
  let j = 0;
  for (const x of v.messages) j = Math.max(j, jaccard(c.words, words(textOf(x))));
  return { requestId: v.id, jaccard: j, attachment: [...c.hashes].some((h) => v.hashes.has(h)) };
}

// Las consultas de asociar respondidas desde una lista de pedidos en orden de creación.
export function inMemory(views: readonly RequestView[]): AssociationQueries {
  return {
    threadRequest: (ids) => views.find((v) => v.messages.some((x) => ids.includes(x.sourceId)))?.id,
    request: (id) => {
      const v = views.find((x) => x.id === id);
      return v === undefined ? undefined : requestOf(v);
    },
    similar: (ps, hashes) => views.map((v) => similarOf({ words: ps, hashes }, v)).filter((x) => x.jaccard > 0 || x.attachment),
  };
}
