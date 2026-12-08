import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import type { AuditEvent, IncomingMessage, Similar, Request, IntakeResult } from './types.ts';
import type { Lists, Repo } from './intake.ts';   // solo tipos: intake.ts importa este archivo
import { words, textOf } from './normalize.ts';

export class BaseIncompatible extends Error { override name = 'BaseIncompatible'; }

export const VERSION = 4;   // 4: English table and key names. 3: sin la tabla avisos (los avisos los arma Notificaciones a partir de los hechos)

// Tabla -> clave de ResultadoIntake. Los nombres de tabla salen de esta constante, nunca de la entrada.
export const LISTS = [
  ['merges', 'merges'],
  ['possible_duplicates', 'possibleDuplicates'],
  ['referrals', 'referrals'],
  ['events', 'events'],
] as const satisfies readonly (readonly [string, keyof Lists])[];

const TABLE: Readonly<Record<keyof Lists, string>> = Object.fromEntries(LISTS.map(([t, k]) => [k, t])) as Record<keyof Lists, string>;

// mensaje_palabras y pedido_adjuntos son índices para buscar candidatos a duplicado sin leer todo:
// las palabras de cada mensaje (las mismas que usa el Jaccard) y los sha256 de los adjuntos de cada pedido.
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
  if (typeof v !== 'string') throw new BaseIncompatible(`La tabla ${table} tiene una columna que no es texto.`);
  return v;
}

function parse(v: unknown, table: string, path: string): unknown {
  const t = text(v, table);
  try {
    return JSON.parse(t) as unknown;
  } catch {
    throw new BaseIncompatible(`La base ${path} tiene una fila ilegible en ${table}.`);
  }
}

export function rows(db: DatabaseSync, table: string, path: string): unknown[] {
  // `tabla` siempre viene de constantes de este archivo.
  return db.prepare(`SELECT json FROM ${table} ORDER BY position`).all().map((f) => parse(f['json'], table, path));
}

// El resultado completo, para el reporte. El procesamiento no lo usa.
export function readResult(db: DatabaseSync, path: string): IntakeResult {
  const requests = rows(db, 'requests', path);
  const [merges, possibleDuplicates, referrals, events] = LISTS.map(([t]) => rows(db, t, path));
  return { requests, merges, possibleDuplicates, referrals, events } as IntakeResult;
}

// Para el canal de hechos (solo lectura). 0 si no hay eventos.
export function lastEventPosition(db: DatabaseSync): number {
  return Number(db.prepare('SELECT coalesce(max(position), 0) AS n FROM events').get()?.['n'] ?? 0);
}

// Eventos con orden > desde, en orden. Un JSON ilegible es BaseIncompatible.
export function eventsSince(db: DatabaseSync, since: number, path: string): { position: number; event: AuditEvent }[] {
  return db.prepare('SELECT position, json FROM events WHERE position > ? ORDER BY position').all(since)
    .map((f) => ({ position: Number(f['position']), event: parse(f['json'], 'events', path) as AuditEvent }));
}

export class RepoSqlite implements Repo {
  #db: DatabaseSync;
  #path: string;
  #sentencias = new Map<string, StatementSync>();

  constructor(db: DatabaseSync, path = ':memory:') {
    this.#db = db;
    this.#path = path;
  }

  #s(sql: string): StatementSync {
    let s = this.#sentencias.get(sql);
    if (s === undefined) {
      s = this.#db.prepare(sql);
      this.#sentencias.set(sql, s);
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

  // Los IDs son contiguos (store.ts lo verifica antes de cada tanda): el siguiente es el último orden + 1.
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
      // Por mensaje: cuántas palabras comparte con el candidato. El Jaccard se calcula acá con los mismos enteros.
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
