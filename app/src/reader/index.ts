import { INTAKE_ACTIONS, SOURCES, cursorNumber } from '../contract/index.ts';
import type { Cursor, EventSource, Event, ManagerEvent, IntakeEvent, PermissionsEvent, Source } from '../contract/index.ts';

export type EventOf = { intake: IntakeEvent; manager: ManagerEvent; permissions: PermissionsEvent };
export type Sources<O extends Source> = { readonly [K in O]: EventSource<EventOf[K]> };
export type Cursors<O extends Source> = { readonly [K in O]: Cursor | null };
export type ReadEvents<O extends Source> = { readonly [K in O]: readonly EventOf[K][] };

export type SyncResult =
  | { readonly kind: 'ok'; readonly fresh: number }
  | { readonly kind: 'invalid_cursor'; readonly source: Source }
  | { readonly kind: 'invalid_event'; readonly source: Source };

export type Read<O extends Source> =
  | { readonly kind: 'ok'; readonly events: ReadEvents<O>; readonly cursors: Cursors<O> }
  | { readonly kind: 'invalid_cursor'; readonly source: Source }
  | { readonly kind: 'invalid_event'; readonly source: Source };

const MANAGER_ACTIONS: Readonly<Record<ManagerEvent['action'], null>> = {
  entered: null, track_assigned: null, taken: null, escalated: null, data_requested: null, version_uploaded: null, ready: null, completed: null,
};
const PERMISSIONS_ACTIONS: Readonly<Record<PermissionsEvent['action'], null>> = { access_allowed: null, access_denied: null, listing: null };

function validAction(source: Source, action: unknown): boolean {
  if (typeof action !== 'string') return false;
  switch (source) {
    case 'intake': return (INTAKE_ACTIONS as readonly string[]).includes(action);
    case 'manager': return Object.hasOwn(MANAGER_ACTIONS, action);
    case 'permissions': return Object.hasOwn(PERMISSIONS_ACTIONS, action);
  }
}

// Valida lo que el módulo necesita para ordenar y deduplicar: origen, id, fecha y acción. No mira los demás campos.
function isValid(source: Source, event: unknown): boolean {
  if (typeof event !== 'object' || event === null) return false;
  const h = event as Record<string, unknown>;
  if (h['source'] !== source) return false;
  const id = h['id'];
  if (typeof id !== 'string' || cursorNumber(source, id) === undefined) return false;
  const at = h['at'];
  if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return false;
  return validAction(source, h['action']);
}

export async function readNew<O extends Source>(f: Sources<O>, sources: readonly O[], since: Cursors<O>): Promise<Read<O>> {
  const events: Partial<Record<Source, readonly Event[]>> = {};
  const cursors: Partial<Record<Source, Cursor | null>> = {};
  for (const source of sources) {
    const r = await f[source].readSince(since[source]);
    if (r.kind === 'invalid_cursor') return { kind: 'invalid_cursor', source };
    for (const h of r.events) {
      if (!isValid(source, h)) return { kind: 'invalid_event', source };
    }
    events[source] = r.events;
    cursors[source] = r.cursor;
  }
  return { kind: 'ok', events: events as ReadEvents<O>, cursors: cursors as Cursors<O> };
}

export function eventKey(h: Event): string {
  return h.source === 'manager' ? `manager|${h.requestId}|${h.commandId}` : h.id;
}

function cursorParts(id: Cursor): { readonly source: number; readonly n: number } {
  const cut = id.indexOf(':');
  return { source: (SOURCES as readonly string[]).indexOf(id.slice(0, cut)), n: Number(id.slice(cut + 1)) };
}

export function compareEvents(a: { readonly at: string; readonly id: Cursor }, b: { readonly at: string; readonly id: Cursor }): number {
  const byInstant = Date.parse(a.at) - Date.parse(b.at);
  if (byInstant !== 0) return byInstant;
  const pa = cursorParts(a.id);
  const pb = cursorParts(b.id);
  if (pa.source !== pb.source) return pa.source - pb.source;
  return pa.n - pb.n;
}

export function oneAtATime<R>(f: () => Promise<R>): () => Promise<R> {
  let inProgress: Promise<R> | null = null;
  return () => {
    if (inProgress !== null) return inProgress;
    const promise: Promise<R> = f().finally(() => { inProgress = null; });
    inProgress = promise;
    return promise;
  };
}
