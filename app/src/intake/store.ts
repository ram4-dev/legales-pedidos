import { DatabaseSync } from 'node:sqlite';
import { closeSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { ErrorLectura, MensajeEntrante, MotivoErrorLectura, Pedido, ResultadoIntake } from './tipos.ts';
import { avanzar } from './intake.ts';
import type { Cursor, FuenteHechos, HechoIntake, LecturaHechos } from '../contrato/hechos.ts';
import { numeroDeCursor } from '../contrato/hechos.ts';
import { aHecho } from './hechos.ts';
import { BaseIncompatible, ESQUEMA, eventosDesde, leerResultado, RepoSqlite, texto, ultimoOrdenEventos, VERSION } from './base.ts';
import { dentroDelRepo } from './rutas.ts';

export { BaseIncompatible };
export const VARIABLE_BASE = 'INTAKE_BASE';
export class RutaBaseInvalida extends Error { override name = 'RutaBaseInvalida'; }

export interface Tanda {
  mensajes: readonly MensajeEntrante[];
  errores?: readonly ErrorLectura[];
  cursores?: Readonly<Record<string, string>>;
}
export type ResultadoEntrada =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string }
  | { clase: 'ya_procesado'; idOrigen: string }
  | { clase: 'error'; archivo: string; motivo: MotivoErrorLectura };

function codigoDe(err: unknown): string {
  const c = (err as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : 'desconocido';
}

export function resolverRutaBase(argumento: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  const r = argumento ?? env[VARIABLE_BASE];
  if (r === undefined || r === '') {
    throw new RutaBaseInvalida(`Falta la ruta de la base del Intake: pasala como argumento o en la variable ${VARIABLE_BASE} (fuera del repo).`);
  }
  if (r === ':memory:') throw new RutaBaseInvalida('La base del Intake tiene que ser un archivo: :memory: solo se usa en tests.');
  return r;
}

function lstatSyncSiExiste(ruta: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(ruta);
  } catch (err) {
    if (codigoDe(err) === 'ENOENT') return undefined;
    throw err;
  }
}

export function abrirStore(ruta: string): Store {
  if (ruta === ':memory:') return new Store(abrirBase(':memory:', ruta), ruta);
  const abs = resolve(ruta);
  let realDir: string;
  try {
    realDir = realpathSync(dirname(abs));
  } catch (err) {
    throw new RutaBaseInvalida(`No se pudo abrir la base ${ruta}: ${codigoDe(err)}`);
  }
  let destino: string;
  try {
    const st = lstatSyncSiExiste(abs);
    // Un enlace simbólico se resuelve; si está colgante, realpathSync falla y se rechaza sin crear nada.
    destino = st === undefined ? join(realDir, basename(abs)) : realpathSync(abs);
  } catch (err) {
    throw new RutaBaseInvalida(`No se pudo abrir la base ${ruta}: ${codigoDe(err)}`);
  }
  if (dentroDelRepo(destino)) {
    throw new RutaBaseInvalida(`La base ${ruta} queda dentro del repo; usá una ruta fuera de él.`);
  }
  try {
    closeSync(openSync(abs, 'a', 0o600));
  } catch (err) {
    throw new RutaBaseInvalida(`No se pudo abrir la base ${ruta}: ${codigoDe(err)}`);
  }
  return new Store(abrirBase(abs, ruta), ruta);
}

function abrirBase(abs: string, ruta: string): DatabaseSync {
  const db = new DatabaseSync(abs);
  try {
    let version: unknown;
    try {
      version = db.prepare('PRAGMA user_version').get()?.['user_version'];
    } catch (err) {
      if ((err as { errcode?: unknown } | null)?.errcode === 26) {
        throw new BaseIncompatible(`La base ${ruta} no es un archivo SQLite.`);
      }
      throw err;
    }
    if (version === 0) {
      const tablas = db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.['n'];
      if (tablas !== 0) throw new BaseIncompatible(`La base ${ruta} no es una base del Intake.`);
      try {
        db.exec(`BEGIN IMMEDIATE; ${ESQUEMA} PRAGMA user_version = ${VERSION}; COMMIT;`);
      } catch (err) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw err;
      }
    } else if (version !== VERSION) {
      throw new BaseIncompatible(`La base ${ruta} tiene la versión ${String(version)}; este código solo entiende la ${VERSION}.`);
    }
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

class Store implements FuenteHechos<HechoIntake> {
  #db: DatabaseSync;
  #ruta: string;

  constructor(db: DatabaseSync, ruta: string) {
    this.#db = db;
    this.#ruta = ruta;
  }

  leerResultado(): ResultadoIntake {
    return leerResultado(this.#db, this.#ruta);
  }

  leerErroresLectura(): ErrorLectura[] {
    return this.#db.prepare('SELECT archivo, motivo FROM errores_lectura ORDER BY orden').all().map((f) => ({
      archivo: texto(f['archivo'], 'errores_lectura'),
      motivo: texto(f['motivo'], 'errores_lectura') as MotivoErrorLectura,
    }));
  }

  leerCursor(fuente: string): string | null {
    const f = this.#db.prepare('SELECT valor FROM cursores WHERE fuente = ?').get(fuente);
    return f === undefined ? null : texto(f['valor'], 'cursores');
  }

  // `entregar` recibe, después del COMMIT, cada pedido que la tanda creó o cambió, una vez y en su estado final:
  // así el Intake le pasa el pedido a quien lo guarda (el Gestor). El Intake no responde consultas de pedidos.
  procesarNuevos(tanda: Tanda, entregar?: (p: Pedido) => void): ResultadoEntrada[] {
    this.#db.exec('BEGIN IMMEDIATE'); // fuera del try: si está bloqueada lanza SQLITE_BUSY sin transacción abierta
    let r: ResultadoEntrada[];
    try {
      r = this.#aplicar(tanda);
      this.#db.exec('COMMIT');
    } catch (err) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw err;
    }
    if (entregar !== undefined) {
      const repo = new RepoSqlite(this.#db, this.#ruta);
      const ids = [...new Set(r.flatMap((x) => (x.clase === 'procesado' ? [x.pedidoId] : [])))];
      for (const id of ids) {
        const p = repo.pedido(id);
        if (p !== undefined) entregar(p);
      }
    }
    return r;
  }

  // El siguiente ID sale del último orden: los IDs tienen que ser P-0001, P-0002, ... sin huecos.
  #verificarIds(): void {
    const f = this.#db.prepare("SELECT orden, id FROM pedidos WHERE id IS NOT printf('P-%04d', orden) ORDER BY orden LIMIT 1").get();
    if (f !== undefined) {
      const esperado = `P-${String(f['orden']).padStart(4, '0')}`;
      throw new BaseIncompatible(`La base ${this.#ruta} tiene pedidos con IDs no contiguos (esperado ${esperado}, encontrado ${String(f['id'])}).`);
    }
  }

  // Solo lee lo que cada mensaje necesita (por índice): no carga mensajes ni pedidos enteros.
  #aplicar(tanda: Tanda): ResultadoEntrada[] {
    this.#verificarIds();
    const pasos = avanzar(new RepoSqlite(this.#db, this.#ruta), tanda.mensajes);

    const errores = tanda.errores ?? [];
    const insError = this.#db.prepare('INSERT OR IGNORE INTO errores_lectura (archivo, motivo) VALUES (?, ?)');
    for (const x of errores) insError.run(x.archivo, x.motivo);

    const upCursor = this.#db.prepare('INSERT INTO cursores (fuente, valor) VALUES (?, ?) ON CONFLICT(fuente) DO UPDATE SET valor = excluded.valor');
    for (const [fuente, valor] of Object.entries(tanda.cursores ?? {})) upCursor.run(fuente, valor);

    return [
      ...pasos,
      ...errores.map((x): ResultadoEntrada => ({ clase: 'error', archivo: x.archivo, motivo: x.motivo })),
    ];
  }

  // Solo lee. Como es async, un BaseIncompatible sale como promesa rechazada.
  async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoIntake>> {
    const n = desde === null ? 0 : numeroDeCursor('intake', desde);
    if (n === undefined || n > ultimoOrdenEventos(this.#db)) return { clase: 'cursor_invalido' };
    const hechos = eventosDesde(this.#db, n, this.#ruta).map(({ orden, evento }) => aHecho(orden, evento, this.#ruta));
    return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
  }

  cerrar(): void {
    this.#db.close();
  }
}
export type { Store };
