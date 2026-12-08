import type { Cursor, EventSource, PermissionsEvent, EventRead } from '../contract/index.ts';
import { oneAtATime } from '../reader/index.ts';

export interface Mirror {
  update(): Promise<void>;                 // reads what is new from the permissions API; called outside the queue
  readonly source: EventSource<PermissionsEvent>;   // reads only what was already copied, no HTTP
}

// Local copy of the permissions events: Audit and Metrics read them from here inside the queue, without waiting on another service.
export function createMirror(remote: EventSource<PermissionsEvent>): Mirror {
  const events: PermissionsEvent[] = [];
  let remoteCursor: Cursor | null = null;
  return {
    // Concurrent calls share one read: an event is never copied twice.
    update: oneAtATime(async () => {
      const l = await remote.readSince(remoteCursor);
      if (l.kind !== 'ok') throw new Error('invalid_cursor');
      events.push(...l.events);
      remoteCursor = l.cursor;
    }),
    source: {
      readSince: async (since): Promise<EventRead<PermissionsEvent>> => {
        const n = since === null ? 0 : events.findIndex((h) => h.id === since) + 1;
        if (n === 0 && since !== null) return { kind: 'invalid_cursor' };
        const fresh = events.slice(n);
        return { kind: 'ok', events: fresh, cursor: fresh.at(-1)?.id ?? since };
      },
    },
  };
}
