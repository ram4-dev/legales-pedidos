import type { Cursor, ManagerStatus, Actor, Event, ManagerEvent, IntakeEvent, PermissionsEvent, Source, UserId } from '../contract/index.ts';
import { compareEvents, eventKey, readNew, oneAtATime } from '../reader/index.ts';
import type { Cursors, Sources, SyncResult } from '../reader/index.ts';

export type Who =
  | { readonly kind: 'user'; readonly id: UserId }
  | { readonly kind: 'module'; readonly module: 'intake' | 'manager' | 'triage' }
  | { readonly kind: 'unidentified' };
type EntryBase = { readonly id: Cursor; readonly at: string; readonly who: Who };
export type AuditEntry = EntryBase & (
  | { readonly source: 'manager'; readonly requestId: string; readonly action: ManagerEvent['action']; readonly from: ManagerStatus | null; readonly to: ManagerStatus }
  | { readonly source: 'intake'; readonly requestId: string; readonly action: IntakeEvent['action'] }
  | { readonly source: 'permissions'; readonly requestId: string; readonly action: 'access_allowed' | 'access_denied' }
  | { readonly source: 'permissions'; readonly action: 'listing'; readonly count: number; readonly requestId?: never });

export interface Audit {
  sync(): Promise<SyncResult>;
  entries(filter?: { readonly requestId?: string }): readonly AuditEntry[];
}

function whoOf(actor: Actor): Who {
  return Object.freeze(actor.kind === 'user'
    ? { kind: 'user', id: actor.id } as const
    : { kind: 'module', module: actor.module } as const);
}

// Field by field: the whole event is never copied.
function toEntry(h: Event): AuditEntry {
  switch (h.source) {
    case 'manager':
      return Object.freeze({ id: h.id, source: 'manager', at: h.at, requestId: h.requestId, who: whoOf(h.actor), action: h.action, from: h.from, to: h.to } as const);
    case 'intake':
      return Object.freeze({ id: h.id, source: 'intake', at: h.at, requestId: h.requestId, who: Object.freeze({ kind: 'module', module: 'intake' } as const), action: h.action } as const);
    case 'permissions': {
      const who = Object.freeze(h.user === null ? { kind: 'unidentified' } as const : { kind: 'user', id: h.user } as const);
      if (h.action === 'listing') return Object.freeze({ id: h.id, source: 'permissions', at: h.at, who, action: 'listing', count: h.count } as const);
      return Object.freeze({ id: h.id, source: 'permissions', at: h.at, requestId: h.requestId, who, action: h.action } as const);
    }
  }
}

export function createAudit(sources: Sources<Source>): Audit {
  let cursors: Cursors<Source> = { intake: null, manager: null, permissions: null };
  const views = new Set<string>();
  const entries: AuditEntry[] = [];

  const sync = oneAtATime(async (): Promise<SyncResult> => {
    const l = await readNew(sources, ['intake', 'manager', 'permissions'], cursors);
    if (l.kind !== 'ok') return l;
    let fresh = 0;
    const events: readonly Event[] = [...l.events.intake, ...l.events.manager, ...l.events.permissions];
    for (const h of events) {
      const key = eventKey(h);
      if (views.has(key)) continue;
      views.add(key);
      fresh += 1;
      entries.push(toEntry(h));
    }
    cursors = l.cursors;
    entries.sort(compareEvents);
    return { kind: 'ok', fresh };
  });

  return Object.freeze({
    sync,
    entries: (filter?: { readonly requestId?: string }): readonly AuditEntry[] => {
      const requestId = filter?.requestId;
      return Object.freeze(requestId === undefined ? [...entries] : entries.filter((e) => e.requestId === requestId));
    },
  });
}
