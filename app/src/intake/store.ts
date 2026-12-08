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
    throw new InvalidBasePath(`Falta la ruta de la base del Intake: pasala como argumento o en la variable ${VARIABLE_BASE} (fuera del repo).`);
  }
  if (r === ':memory:') throw new InvalidBasePath('La base del Intake tiene que ser un archivo: :memory: solo se usa en tests.');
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
    throw new InvalidBasePath(`No se pudo abrir la base ${path}: ${codeOf(err)}`);
  }
  let destination: string;
  try {
    const st = lstatSyncIfExists(abs);
    // Un enlace simbólico se resuelve; si está colgante, realpathSync falla y se rechaza sin crear nada.
    destination = st === undefined ? join(realDir, basename(abs)) : realpathSync(abs);
  } catch (err) {
    throw new InvalidBasePath(`No se pudo abrir la base ${path}: ${codeOf(err)}`);
  }
  if (insideRepo(destination)) {
    throw new InvalidBasePath(`La base ${path} queda dentro del repo; usá una ruta fuera de él.`);
  }
  try {
    closeSync(openSync(abs, 'a', 0o600));
  } catch (err) {
    throw new InvalidBasePath(`No se pudo abrir la base ${path}: ${codeOf(err)}`);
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
        throw new BaseIncompatible(`La base ${path} no es un archivo SQLite.`);
      }
      throw err;
    }
    if (version === 0) {
      const tables = db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.['n'];
      if (tables !== 0) throw new BaseIncompatible(`La base ${path} no es una base del Intake.`);
      try {
        db.exec(`BEGIN IMMEDIATE; ${SCHEMA} PRAGMA user_version = ${VERSION}; COMMIT;`);
      } catch (err) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw err;
      }
    } else if (version !== VERSION) {
      throw new BaseIncompatible(`La base ${path} tiene la versión ${String(version)}; este código solo entiende la ${VERSION}.`);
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

  // `entregar` recibe, después del COMMIT, cada pedido que la tanda creó o cambió, una vez y en su estado final:
  // así el Intake le pasa el pedido a quien lo guarda (el Gestor). El Intake no responde consultas de pedidos.
  processNew(batch: Batch, deliver?: (p: Request) => void): EntryResult[] {
    this.#db.exec('BEGIN IMMEDIATE'); // fuera del try: si está bloqueada lanza SQLITE_BUSY sin transacción abierta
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

  // El siguiente ID sale del último orden: los IDs tienen que ser P-0001, P-0002, ... sin huecos.
  #verifyIds(): void {
    const f = this.#db.prepare("SELECT position, id FROM requests WHERE id IS NOT printf('P-%04d', position) ORDER BY position LIMIT 1").get();
    if (f !== undefined) {
      const expected = `P-${String(f['position']).padStart(4, '0')}`;
      throw new BaseIncompatible(`La base ${this.#path} tiene pedidos con IDs no contiguos (esperado ${expected}, encontrado ${String(f['id'])}).`);
    }
  }

  // Solo lee lo que cada mensaje necesita (por índice): no carga mensajes ni pedidos enteros.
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

  // Solo lee. Como es async, un BaseIncompatible sale como promesa rechazada.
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
