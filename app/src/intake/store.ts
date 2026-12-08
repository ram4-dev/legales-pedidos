import { DatabaseSync } from 'node:sqlite';
import { closeSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { ReadError, IncomingMessage, ReadErrorReason, Request, IntakeResult } from './types.ts';
import { advance } from './intake.ts';
import type { Cursor, EventSource, IntakeEvent, EventRead } from '../contract/index.ts';
import { cursorNumber } from '../contract/index.ts';
import { toEvent } from './events.ts';
import { BaseIncompatible, SCHEMA, eventsSince, readResult, RepoSqlite, text, lastEventPosition, VERSION } from './base.ts';
import { insideRepo } from './paths.ts';

export { BaseIncompatible };
export const VARIABLE_BASE = 'INTAKE_BASE';
export class InvalidBasePath extends Error { override name = 'InvalidBasePath'; }

export interface Batch {
  messages: readonly IncomingMessage[];
  errors?: readonly ReadError[];
  cursors?: Readonly<Record<string, string>>;
}
export type EntryResult =
  | { kind: 'processed'; sourceId: string; requestId: string }
  | { kind: 'already_processed'; sourceId: string }
  | { kind: 'error'; file: string; reason: ReadErrorReason };

function codeOf(err: unknown): string {
  const c = (err as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : 'unknown';
}

export function resolveBasePath(argument: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  const r = argument ?? env[VARIABLE_BASE];
  if (r === undefined || r === '') {
    throw new InvalidBasePath(`Missing the Intake database path: pass it as an argument or in the ${VARIABLE_BASE} variable (outside the repo).`);
  }
  if (r === ':memory:') throw new InvalidBasePath('The Intake database must be a file: :memory: is only used in tests.');
  return r;
}

function lstatSyncIfExists(path: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(path);
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return undefined;
    throw err;
  }
}

export function openStore(path: string): Store {
  if (path === ':memory:') return new Store(openBase(':memory:', path), path);
  const abs = resolve(path);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    throw new InvalidBasePath(`Could not open the database ${path}: ${codeOf(err)}`);
  }
  let destination: string;
  try {
    const st = lstatSyncIfExists(abs);
    // A symbolic link is resolved; if it is dangling, realpathSync fails and it is rejected without creating anything.
    destination = st === undefined ? join(realDir, basename(abs)) : realpathSync(abs);
  } catch (err) {
    throw new InvalidBasePath(`Could not open the database ${path}: ${codeOf(err)}`);
  }
  if (insideRepo(destination)) {
    throw new InvalidBasePath(`The database ${path} is inside the repo; use a path outside it.`);
  }
  try {
    closeSync(openSync(abs, 'a', 0o600));
  } catch (err) {
    throw new InvalidBasePath(`Could not open the database ${path}: ${codeOf(err)}`);
  }
  return new Store(openBase(abs, path), path);
}

function openBase(abs: string, path: string): DatabaseSync {
  const db = new DatabaseSync(abs);
  try {
    let version: unknown;
    try {
      version = db.prepare('PRAGMA user_version').get()?.['user_version'];
    } catch (err) {
      if ((err as { errcode?: unknown } | null)?.errcode === 26) {
        throw new BaseIncompatible(`The database ${path} is not a SQLite file.`);
      }
      throw err;
    }
    if (version === 0) {
      const tables = db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.['n'];
      if (tables !== 0) throw new BaseIncompatible(`The database ${path} is not an Intake database.`);
      try {
        db.exec(`BEGIN IMMEDIATE; ${SCHEMA} PRAGMA user_version = ${VERSION}; COMMIT;`);
      } catch (err) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw err;
      }
    } else if (version !== VERSION) {
      throw new BaseIncompatible(`The database ${path} has version ${String(version)}; this code only understands ${VERSION}.`);
    }
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

class Store implements EventSource<IntakeEvent> {
  #db: DatabaseSync;
  #path: string;

  constructor(db: DatabaseSync, path: string) {
    this.#db = db;
    this.#path = path;
  }

  readResult(): IntakeResult {
    return readResult(this.#db, this.#path);
  }

  readReadErrors(): ReadError[] {
    return this.#db.prepare('SELECT file, reason FROM read_errors ORDER BY position').all().map((f) => ({
      file: text(f['file'], 'read_errors'),
      reason: text(f['reason'], 'read_errors') as ReadErrorReason,
    }));
  }

  readCursor(source: string): string | null {
    const f = this.#db.prepare('SELECT value FROM cursors WHERE source = ?').get(source);
    return f === undefined ? null : text(f['value'], 'cursors');
  }

  // `deliver` gets, after the COMMIT, each request the batch created or changed, once and in its final state:
  // this is how the Intake hands the request to whoever stores it (the Manager). The Intake does not answer request queries.
  processNew(batch: Batch, deliver?: (p: Request) => void): EntryResult[] {
    this.#db.exec('BEGIN IMMEDIATE'); // outside the try: if it is locked it throws SQLITE_BUSY with no open transaction
    let r: EntryResult[];
    try {
      r = this.#apply(batch);
      this.#db.exec('COMMIT');
    } catch (err) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw err;
    }
    if (deliver !== undefined) {
      const repo = new RepoSqlite(this.#db, this.#path);
      const ids = [...new Set(r.flatMap((x) => (x.kind === 'processed' ? [x.requestId] : [])))];
      for (const id of ids) {
        const p = repo.request(id);
        if (p !== undefined) deliver(p);
      }
    }
    return r;
  }

  // The next ID comes from the last position: IDs must be P-0001, P-0002, ... with no gaps.
  #verifyIds(): void {
    const f = this.#db.prepare("SELECT position, id FROM requests WHERE id IS NOT printf('P-%04d', position) ORDER BY position LIMIT 1").get();
    if (f !== undefined) {
      const expected = `P-${String(f['position']).padStart(4, '0')}`;
      throw new BaseIncompatible(`The database ${this.#path} has requests with non-contiguous IDs (expected ${expected}, found ${String(f['id'])}).`);
    }
  }

  // Reads only what each message needs (by index): it loads no whole messages or requests.
  #apply(batch: Batch): EntryResult[] {
    this.#verifyIds();
    const steps = advance(new RepoSqlite(this.#db, this.#path), batch.messages);

    const errors = batch.errors ?? [];
    const insError = this.#db.prepare('INSERT OR IGNORE INTO read_errors (file, reason) VALUES (?, ?)');
    for (const x of errors) insError.run(x.file, x.reason);

    const upCursor = this.#db.prepare('INSERT INTO cursors (source, value) VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET value = excluded.value');
    for (const [source, value] of Object.entries(batch.cursors ?? {})) upCursor.run(source, value);

    return [
      ...steps,
      ...errors.map((x): EntryResult => ({ kind: 'error', file: x.file, reason: x.reason })),
    ];
  }

  // Read only. Since it is async, a BaseIncompatible comes out as a rejected promise.
  async readSince(since: Cursor | null): Promise<EventRead<IntakeEvent>> {
    const n = since === null ? 0 : cursorNumber('intake', since);
    if (n === undefined || n > lastEventPosition(this.#db)) return { kind: 'invalid_cursor' };
    const events = eventsSince(this.#db, n, this.#path).map(({ position, event }) => toEvent(position, event, this.#path));
    return { kind: 'ok', events, cursor: events.at(-1)?.id ?? since };
  }

  close(): void {
    this.#db.close();
  }
}
export type { Store };
