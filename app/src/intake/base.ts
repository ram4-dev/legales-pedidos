import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import type { AuditEvent, IncomingMessage, Similar, Request, IntakeResult } from './types.ts';
import type { Lists, Repo } from './intake.ts';   // types only: intake.ts imports this file
import { words, textOf } from './normalize.ts';

export class BaseIncompatible extends Error { override name = 'BaseIncompatible'; }

export const VERSION = 4;   // 4: English table and key names. 3: no notices table (Notifications builds notices from the events)

// Table -> IntakeResult key. Table names come from this constant, never from input.
export const LISTS = [
  ['merges', 'merges'],
  ['possible_duplicates', 'possibleDuplicates'],
  ['referrals', 'referrals'],
  ['events', 'events'],
] as const satisfies readonly (readonly [string, keyof Lists])[];

const TABLE: Readonly<Record<keyof Lists, string>> = Object.fromEntries(LISTS.map(([t, k]) => [k, t])) as Record<keyof Lists, string>;

// message_words and request_attachments are indexes to find duplicate candidates without reading everything:
// the words of each message (the same ones the Jaccard uses) and the sha256 of each request's attachments.
export const SCHEMA = `
  CREATE TABLE messages (
    position INTEGER PRIMARY KEY, source_id TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL,
    word_count INTEGER NOT NULL, json TEXT NOT NULL
  );
  CREATE INDEX messages_by_request ON messages (request_id, position);
  CREATE TABLE message_words (word TEXT NOT NULL, message INTEGER NOT NULL, PRIMARY KEY (word, message)) WITHOUT ROWID;
  CREATE TABLE requests  (position INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
  CREATE TABLE request_attachments (sha256 TEXT NOT NULL, request_id TEXT NOT NULL, PRIMARY KEY (sha256, request_id)) WITHOUT ROWID;
  CREATE TABLE merges            (position INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE possible_duplicates (position INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE referrals        (position INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
  CREATE TABLE events             (position INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE read_errors (position INTEGER PRIMARY KEY, file TEXT NOT NULL, reason TEXT NOT NULL, UNIQUE (file, reason));
  CREATE TABLE cursors (source TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export function formatId(n: number): string {
  return `P-${String(n).padStart(4, '0')}`;
}

export function openBaseInMemory(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`${SCHEMA} PRAGMA user_version = ${VERSION};`);
  return db;
}

export function text(v: unknown, table: string): string {
  if (typeof v !== 'string') throw new BaseIncompatible(`Table ${table} has a column that is not text.`);
  return v;
}

function parse(v: unknown, table: string, path: string): unknown {
  const t = text(v, table);
  try {
    return JSON.parse(t) as unknown;
  } catch {
    throw new BaseIncompatible(`The database ${path} has an unreadable row in ${table}.`);
  }
}

export function rows(db: DatabaseSync, table: string, path: string): unknown[] {
  // `table` always comes from constants in this file.
  return db.prepare(`SELECT json FROM ${table} ORDER BY position`).all().map((f) => parse(f['json'], table, path));
}

// The full result, for the report. Processing does not use it.
export function readResult(db: DatabaseSync, path: string): IntakeResult {
  const requests = rows(db, 'requests', path);
  const [merges, possibleDuplicates, referrals, events] = LISTS.map(([t]) => rows(db, t, path));
  return { requests, merges, possibleDuplicates, referrals, events } as IntakeResult;
}

// For the event feed (read only). 0 if there are no events.
export function lastEventPosition(db: DatabaseSync): number {
  return Number(db.prepare('SELECT coalesce(max(position), 0) AS n FROM events').get()?.['n'] ?? 0);
}

// Events with position > since, in order. Unreadable JSON is BaseIncompatible.
export function eventsSince(db: DatabaseSync, since: number, path: string): { position: number; event: AuditEvent }[] {
  return db.prepare('SELECT position, json FROM events WHERE position > ? ORDER BY position').all(since)
    .map((f) => ({ position: Number(f['position']), event: parse(f['json'], 'events', path) as AuditEvent }));
}

export class RepoSqlite implements Repo {
  #db: DatabaseSync;
  #path: string;
  #statements = new Map<string, StatementSync>();

  constructor(db: DatabaseSync, path = ':memory:') {
    this.#db = db;
    this.#path = path;
  }

  #s(sql: string): StatementSync {
    let s = this.#statements.get(sql);
    if (s === undefined) {
      s = this.#db.prepare(sql);
      this.#statements.set(sql, s);
    }
    return s;
  }

  messageExists(sourceId: string): boolean {
    return this.#s('SELECT 1 FROM messages WHERE source_id = ?').get(sourceId) !== undefined;
  }

  saveMessage(m: IncomingMessage, requestId: string): void {
    const ps = words(textOf(m));
    const { lastInsertRowid: position } = this.#s('INSERT INTO messages (source_id, request_id, word_count, json) VALUES (?, ?, ?, ?)')
      .run(m.sourceId, requestId, ps.size, JSON.stringify(m));
    const ins = this.#s('INSERT INTO message_words (word, message) VALUES (?, ?)');
    for (const p of ps) ins.run(p, position);
  }

  messagesOf(requestId: string): IncomingMessage[] {
    return this.#s('SELECT json FROM messages WHERE request_id = ? ORDER BY position').all(requestId)
      .map((f) => parse(f['json'], 'messages', this.#path) as IncomingMessage);
  }

  request(id: string): Request | undefined {
    const f = this.#s('SELECT json FROM requests WHERE id = ?').get(id);
    return f === undefined ? undefined : parse(f['json'], 'requests', this.#path) as Request;
  }

  saveRequest(p: Request): void {
    this.#s('INSERT INTO requests (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json')
      .run(p.id, JSON.stringify(p));
    const ins = this.#s('INSERT OR IGNORE INTO request_attachments (sha256, request_id) VALUES (?, ?)');
    for (const a of p.attachments) ins.run(a.sha256, p.id);
  }

  // IDs are contiguous (store.ts checks it before each batch): the next one is the last position + 1.
  nextId(): string {
    const f = this.#s('SELECT coalesce(max(position), 0) AS n FROM requests').get();
    return formatId(Number(f?.['n'] ?? 0) + 1);
  }

  wasReferred(requestId: string): boolean {
    return this.#s('SELECT 1 FROM referrals WHERE request_id = ?').get(requestId) !== undefined;
  }

  add<K extends keyof Lists>(list: K, x: Lists[K]): void {
    const table = TABLE[list];
    if (list === 'referrals') {
      this.#s(`INSERT INTO ${table} (request_id, json) VALUES (?, ?)`).run((x as Lists['referrals']).requestId, JSON.stringify(x));
    } else {
      this.#s(`INSERT INTO ${table} (json) VALUES (?)`).run(JSON.stringify(x));
    }
  }

  threadRequest(ids: readonly string[]): string | undefined {
    if (ids.length === 0) return undefined;
    const f = this.#s(`
      SELECT p.id FROM messages m JOIN requests p ON p.id = m.request_id
      WHERE m.source_id IN (SELECT value FROM json_each(?))
      ORDER BY p.position LIMIT 1`).get(JSON.stringify(ids));
    return f === undefined ? undefined : text(f['id'], 'requests');
  }

  similar(ps: ReadonlySet<string>, hashes: ReadonlySet<string>): Similar[] {
    const byRequest = new Map<string, { position: number; jaccard: number; attachment: boolean }>();
    const row = (id: string, position: number) => {
      let x = byRequest.get(id);
      if (x === undefined) {
        x = { position, jaccard: 0, attachment: false };
        byRequest.set(id, x);
      }
      return x;
    };
    if (ps.size > 0) {
      // Per message: how many words it shares with the candidate. The Jaccard is computed here with the same integers.
      const common = this.#s(`
        SELECT m.request_id AS request, p.position AS position, m.word_count AS n, c.common AS common
        FROM (
          SELECT message, count(*) AS common FROM message_words
          WHERE word IN (SELECT value FROM json_each(?)) GROUP BY message
        ) c
        JOIN messages m ON m.position = c.message
        JOIN requests p ON p.id = m.request_id`).all(JSON.stringify([...ps]));
      for (const f of common) {
        const c = Number(f['common']);
        const j = c / (ps.size + Number(f['n']) - c);
        const x = row(text(f['request'], 'messages'), Number(f['position']));
        if (j > x.jaccard) x.jaccard = j;
      }
    }
    if (hashes.size > 0) {
      const withAttachment = this.#s(`
        SELECT a.request_id AS request, p.position AS position FROM request_attachments a JOIN requests p ON p.id = a.request_id
        WHERE a.sha256 IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...hashes]));
      for (const f of withAttachment) row(text(f['request'], 'request_attachments'), Number(f['position'])).attachment = true;
    }
    return [...byRequest].sort(([, a], [, b]) => a.position - b.position)
      .map(([requestId, x]) => ({ requestId, jaccard: x.jaccard, attachment: x.attachment }));
  }
}
