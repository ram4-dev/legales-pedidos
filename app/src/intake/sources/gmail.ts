import type { EntryResult, Store } from '../store.ts';   // solo tipos: no carga la base
import type { ReadError, IncomingMessage } from '../types.ts';
import { ReadFailure, readEmail } from '../readers/email.ts';

export const SOURCE = 'gmail';
export const RECENT_CAP = 500;
export class ExpiredHistory extends Error { override name = 'ExpiredHistory'; }
export class ImportWithCursor extends Error {
  override name = 'ImportWithCursor';
  constructor() { super('--import solo vale en la primera corrida: la base ya tiene cursor de gmail.'); }
}
export interface HistoryPage { ids: string[]; historyId: string; next?: string }
export interface RawMessage { id: string; labelIds: string[]; raw: string }   // raw: base64url, como lo da Gmail
export interface GmailClient {
  currentHistoryId(): Promise<string>;                                   // users.getProfile
  history(since: string, page?: string): Promise<HistoryPage>;  // users.history.list; 404 => HistorialVencido
  recent(bound: number): Promise<{ ids: string[]; hasMore: boolean }>; // users.messages.list labelIds=INBOX
  rawMessage(id: string): Promise<RawMessage | null>;                   // users.messages.get format=raw; 404 => null
}
export type Destination = Pick<Store, 'readCursor' | 'processNew'>;
export interface BatchReport {
  mode: 'initial' | 'incremental' | 'resync' | 'import';
  since: string | null;           // cursor leído al empezar
  until: string;                  // historyId guardado (o el mismo desde si no se escribió)
  omitted: number;
  hasMore: boolean;                // la resincronización o importación llegó al tope
  entries: EntryResult[];   // las de procesarNuevos; [] si no se escribió
}

// Baja cada id una vez, en serie y en orden de primera aparición. Lo que no está en Recibidos
// (o ya no existe) se omite; lo ilegible queda como error de lectura sin frenar la tanda.
async function readIds(c: GmailClient, ids: readonly string[]): Promise<{ messages: IncomingMessage[]; errors: ReadError[]; omitted: number }> {
  const messages: IncomingMessage[] = [];
  const errors: ReadError[] = [];
  let omitted = 0;
  for (const id of new Set(ids)) {
    const m = await c.rawMessage(id);
    if (m === null || !m.labelIds.includes('INBOX')) {
      omitted += 1;
      continue;
    }
    const file = `gmail:${m.id}`;
    try {
      messages.push(await readEmail(file, Buffer.from(m.raw, 'base64url')));
    } catch (e) {
      if (!(e instanceof ReadFailure)) throw e;
      errors.push({ file, reason: e.reason });
    }
  }
  return { messages, errors, omitted };
}

// Una corrida = una tanda: mensajes y cursor se guardan juntos en un solo procesarNuevos.
// Cualquier excepción (salvo el historial vencido) sale sin escribir, así que el cursor no se mueve.
export async function sync(c: GmailClient, d: Destination, op: { import?: number } = {}): Promise<BatchReport> {
  const since = d.readCursor(SOURCE);
  if (since !== null && op.import !== undefined) throw new ImportWithCursor();
  if (since === null && op.import === undefined) {
    const until = await c.currentHistoryId();
    const entries = d.processNew({ messages: [], cursors: { [SOURCE]: until } });
    return { mode: 'initial', since, until, omitted: 0, hasMore: false, entries };
  }
  if (since !== null) {
    const ids: string[] = [];
    let until = since;
    let page: string | undefined;
    let expired = false;
    try {
      do {
        const p = await c.history(since, page);
        ids.push(...p.ids);
        until = p.historyId;
        page = p.next;
      } while (page !== undefined);
    } catch (e) {
      if (!(e instanceof ExpiredHistory)) throw e;
      expired = true;
    }
    if (!expired) {
      const l = await readIds(c, ids);
      const nothing = l.messages.length === 0 && l.errors.length === 0 && until === since;
      const entries = nothing ? [] : d.processNew({ messages: l.messages, errors: l.errors, cursors: { [SOURCE]: until } });
      return { mode: 'incremental', since, until, omitted: l.omitted, hasMore: false, entries };
    }
  }
  // Resincronización o importación: el historyId se toma ANTES de listar, para no perder lo que llegue mientras.
  const until = await c.currentHistoryId();
  const r = await c.recent(Math.min(op.import ?? RECENT_CAP, RECENT_CAP));
  const l = await readIds(c, r.ids);
  const entries = d.processNew({ messages: l.messages, errors: l.errors, cursors: { [SOURCE]: until } });
  return { mode: since === null ? 'import' : 'resync', since, until, omitted: l.omitted, hasMore: r.hasMore, entries };
}
