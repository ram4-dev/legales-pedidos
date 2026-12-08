import type { UserId } from './people.ts';

export const SOURCES = ['intake', 'manager', 'permissions'] as const;
export type Source = (typeof SOURCES)[number];
export type Cursor = string;   // `${Source}:${n}`, n an integer ≥ 1. Opaque to readers

// Throws RangeError if n is not a safe integer ≥ 1: that is a producer bug, not a domain result.
export function cursor(source: Source, n: number): Cursor {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(`The cursor number must be a safe integer ≥ 1 (got ${String(n)}).`);
  return `${source}:${n}`;
}

// Accepts only /^<source>:[1-9][0-9]*$/ with a safe integer. Otherwise, undefined.
export function cursorNumber(source: Source, c: Cursor): number | undefined {
  const prefix = `${source}:`;
  if (!c.startsWith(prefix)) return undefined;
  const rest = c.slice(prefix.length);
  if (!/^[1-9][0-9]*$/.test(rest)) return undefined;
  const n = Number(rest);
  return Number.isSafeInteger(n) ? n : undefined;
}

export type EventRead<H> =
  | { readonly kind: 'ok'; readonly events: readonly H[]; readonly cursor: Cursor | null }   // cursor: id of the last one; with nothing new, the one passed in
  | { readonly kind: 'invalid_cursor' };                                                    // malformed, from another source, or past the last one
export interface EventSource<H> { readSince(since: Cursor | null): Promise<EventRead<H>> }

export interface NoContent {
  subject?: never; body?: never; fields?: never; attachments?: never; text?: never; sourceId?: never;
}
export const CONTENT_KEYS = ['subject', 'body', 'fields', 'attachments', 'text', 'sourceId'] as const satisfies readonly (keyof NoContent)[];

export type PermissionsChange =
  | { readonly action: 'access_allowed' | 'access_denied'; readonly requestId: string; readonly count?: never }
  | { readonly action: 'listing'; readonly count: number; readonly requestId?: never };   // count = decisions returned; no request ID
export type PermissionsEventData = NoContent & { readonly user: UserId | null } & PermissionsChange;   // what the logger chooses
export type PermissionsEvent = { readonly id: Cursor; readonly source: 'permissions'; readonly at: string } & PermissionsEventData;
