import type { UserId } from './people.ts';

export const SOURCES = ['intake', 'manager', 'permissions'] as const;
export type Source = (typeof SOURCES)[number];
export type Cursor = string;   // `${Origen}:${n}`, n entero ≥ 1. Opaco para quien lee

// Lanza RangeError si n no es un entero seguro ≥ 1: es un error del productor, no un resultado de dominio.
export function cursor(source: Source, n: number): Cursor {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(`El número de cursor tiene que ser un entero seguro ≥ 1 (recibido ${String(n)}).`);
  return `${source}:${n}`;
}

// Acepta solo /^<origen>:[1-9][0-9]*$/ con un entero seguro. Si no, undefined.
export function cursorNumber(source: Source, c: Cursor): number | undefined {
  const prefix = `${source}:`;
  if (!c.startsWith(prefix)) return undefined;
  const rest = c.slice(prefix.length);
  if (!/^[1-9][0-9]*$/.test(rest)) return undefined;
  const n = Number(rest);
  return Number.isSafeInteger(n) ? n : undefined;
}

export type EventRead<H> =
  | { readonly kind: 'ok'; readonly events: readonly H[]; readonly cursor: Cursor | null }   // cursor: id del último; sin novedades, el que se pasó
  | { readonly kind: 'invalid_cursor' };                                                    // mal formado, de otro origen o posterior al último
export interface EventSource<H> { readSince(since: Cursor | null): Promise<EventRead<H>> }

export interface NoContent {
  subject?: never; body?: never; fields?: never; attachments?: never; text?: never; sourceId?: never;
}
export const CONTENT_KEYS = ['subject', 'body', 'fields', 'attachments', 'text', 'sourceId'] as const satisfies readonly (keyof NoContent)[];

export type PermissionsChange =
  | { readonly action: 'access_allowed' | 'access_denied'; readonly requestId: string; readonly count?: never }
  | { readonly action: 'listing'; readonly count: number; readonly requestId?: never };   // cantidad = decisiones devueltas; sin ID de pedido
export type PermissionsEventData = NoContent & { readonly user: UserId | null } & PermissionsChange;   // lo que elige quien registra
export type PermissionsEvent = { readonly id: Cursor; readonly source: 'permissions'; readonly at: string } & PermissionsEventData;
