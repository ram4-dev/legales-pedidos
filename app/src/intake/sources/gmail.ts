import type { EntryResult, Store } from '../store.ts';   // types only: does not load the database
import type { ReadError, IncomingMessage } from '../types.ts';
import { ReadFailure, readEmail } from '../readers/email.ts';

export const SOURCE = 'gmail';
export const RECENT_CAP = 500;
export class ExpiredHistory extends Error { override name = 'ExpiredHistory'; }
export class ImportWithCursor extends Error {
  override name = 'ImportWithCursor';
  constructor() { super('--import is only valid on the first run: the database already has a gmail cursor.'); }
}
export interface HistoryPage { ids: string[]; historyId: string; next?: string }
export interface RawMessage { id: string; labelIds: string[]; raw: string }   // raw: base64url, as Gmail gives it
export interface GmailClient {
  currentHistoryId(): Promise<string>;                                   // users.getProfile
  history(since: string, page?: string): Promise<HistoryPage>;  // users.history.list; 404 => ExpiredHistory
  recent(bound: number): Promise<{ ids: string[]; hasMore: boolean }>; // users.messages.list labelIds=INBOX
  rawMessage(id: string): Promise<RawMessage | null>;                   // users.messages.get format=raw; 404 => null
}
export type Destination = Pick<Store, 'readCursor' | 'processNew'>;
export interface BatchReport {
  mode: 'initial' | 'incremental' | 'resync' | 'import';
  since: string | null;           // cursor read at the start
  until: string;                  // saved historyId (or the same since if nothing was written)
  omitted: number;
  hasMore: boolean;                // the resync or import reached the limit
  entries: EntryResult[];   // the ones from processNew; [] if nothing was written
}

// Fetches each id once, serially and in order of first appearance. Whatever is not in the Inbox
// (or no longer exists) is skipped; whatever is unreadable becomes a read error without stopping the batch.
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

// One run = one batch: messages and cursor are saved together in a single processNew.
// Any exception (except expired history) leaves without writing, so the cursor does not move.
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
  // Resync or import: the historyId is taken BEFORE listing, so nothing that arrives meanwhile is lost.
  const until = await c.currentHistoryId();
  const r = await c.recent(Math.min(op.import ?? RECENT_CAP, RECENT_CAP));
  const l = await readIds(c, r.ids);
  const entries = d.processNew({ messages: l.messages, errors: l.errors, cursors: { [SOURCE]: until } });
  return { mode: since === null ? 'import' : 'resync', since, until, omitted: l.omitted, hasMore: r.hasMore, entries };
}
