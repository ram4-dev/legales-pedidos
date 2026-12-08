import { cursor, cursorNumber } from '../../contract/src/index.ts';
import type { Cursor, PermissionsEventData, EventSource, PermissionsEvent, EventRead } from '../../contract/src/index.ts';

// The only thing the caller chooses. The log sets id, source and at.
export type AccessData = PermissionsEventData;

export class AccessLog implements EventSource<PermissionsEvent> {
  readonly #events: PermissionsEvent[] = [];   // append-only: no methods to edit or delete
  readonly #clock: () => string;            // ISO 8601

  constructor(clock: () => string = () => new Date().toISOString()) {
    this.#clock = clock;
  }

  async record(d: PermissionsEventData): Promise<PermissionsEvent> {
    // The id and the push run with no await in between, so concurrent calls never repeat an id. Key by key, never a spread of d.
    const id = cursor('permissions', this.#events.length + 1);
    const at = this.#clock();
    const event: PermissionsEvent = Object.freeze(d.action === 'listing'
      ? { id, source: 'permissions', at, user: d.user, action: 'listing', count: d.count } as const
      : { id, source: 'permissions', at, requestId: d.requestId, user: d.user, action: d.action } as const);
    this.#events.push(event);
    return event;
  }

  async readSince(since: Cursor | null): Promise<EventRead<PermissionsEvent>> {
    const n = since === null ? 0 : cursorNumber('permissions', since);
    if (n === undefined || n > this.#events.length) return { kind: 'invalid_cursor' };
    const events = this.#events.slice(n);
    return { kind: 'ok', events, cursor: events.at(-1)?.id ?? since };
  }
}
