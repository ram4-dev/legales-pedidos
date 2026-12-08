import { cursorNumber } from '../../src/contract/index.ts';
import type { Cursor, EventSource, Event, ManagerEvent, IntakeEvent, PermissionsEvent, EventRead, Source } from '../../src/contract/index.ts';

export interface FictitiousSource<H extends Event> extends EventSource<H> {
  add(...events: readonly H[]): void;    // appends them without any validation (the invalid_event tests need this)
  empty(): void;                            // the source loses what it had: a saved cursor ends up past the last event
  readonly calls: (Cursor | null)[];      // the `since` values received, in order
  failure: Error | null;                       // if not null, readSince rejects with this error
}

// Same semantics as the Intake's Store.readSince: ids are contiguous from 1 and event n is at position n - 1.
export function fictitiousSource<H extends Event>(origin: Source, events: readonly H[] = []): FictitiousSource<H> {
  let saved: H[] = [...events];
  const calls: (Cursor | null)[] = [];
  const source: FictitiousSource<H> = {
    calls,
    failure: null,
    add(...fresh: readonly H[]): void {
      saved.push(...fresh);
    },
    empty(): void {
      saved = [];
    },
    async readSince(since: Cursor | null): Promise<EventRead<H>> {
      calls.push(since);
      if (source.failure !== null) throw source.failure;
      if (since === null) {
        const all = [...saved];
        return { kind: 'ok', events: all, cursor: all.at(-1)?.id ?? null };
      }
      const n = cursorNumber(origin, since);
      if (n === undefined || n > saved.length) return { kind: 'invalid_cursor' };
      const fresh = saved.slice(n);
      return { kind: 'ok', events: fresh, cursor: fresh.at(-1)?.id ?? since };
    },
  };
  return source;
}

export interface FictitiousSources {
  intake: FictitiousSource<IntakeEvent>;
  manager: FictitiousSource<ManagerEvent>;
  permissions: FictitiousSource<PermissionsEvent>;
}

export function fictitiousSources(events: readonly Event[] = []): FictitiousSources {
  const f: FictitiousSources = {
    intake: fictitiousSource<IntakeEvent>('intake'),
    manager: fictitiousSource<ManagerEvent>('manager'),
    permissions: fictitiousSource<PermissionsEvent>('permissions'),
  };
  for (const h of events) addEvent(f, h);
  return f;
}

export function addEvent(f: FictitiousSources, h: Event): void {
  switch (h.source) {
    case 'intake': f.intake.add(h); break;
    case 'manager': f.manager.add(h); break;
    case 'permissions': f.permissions.add(h); break;
  }
}
