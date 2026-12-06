import { DatabaseSync } from 'node:sqlite';
import { closeSync, lstatSync, openSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ErrorLectura, MensajeEntrante, MotivoErrorLectura, Pedido, ResultadoIntake } from './tipos.ts';
import { avanzar, estadoInicial, formatearId, resultadoDe } from './intake.ts';

export const VARIABLE_BASE = 'INTAKE_BASE';
export class RutaBaseInvalida extends Error { override name = 'RutaBaseInvalida'; }
export class BaseIncompatible extends Error { override name = 'BaseIncompatible'; }

export interface Tanda {
  mensajes: readonly MensajeEntrante[];
  errores?: readonly ErrorLectura[];
  cursores?: Readonly<Record<string, string>>;
}
export type ResultadoEntrada =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string }
  | { clase: 'ya_procesado'; idOrigen: string }
  | { clase: 'error'; archivo: string; motivo: MotivoErrorLectura };

const VERSION = 1;

// Tabla -> clave de ResultadoIntake. Los nombres de tabla salen de esta constante, nunca de la entrada.
const LISTAS = [
  ['fusiones', 'fusiones'],
  ['posibles_duplicados', 'posiblesDuplicados'],
  ['derivaciones', 'derivaciones'],
  ['avisos', 'avisos'],
  ['eventos', 'eventos'],
] as const;

const ESQUEMA = `
  CREATE TABLE mensajes (orden INTEGER PRIMARY KEY, id_origen TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
  CREATE TABLE pedidos  (orden INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
  CREATE TABLE fusiones            (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE posibles_duplicados (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE derivaciones        (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE avisos              (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE eventos             (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE errores_lectura (orden INTEGER PRIMARY KEY, archivo TEXT NOT NULL, motivo TEXT NOT NULL, UNIQUE (archivo, motivo));
  CREATE TABLE cursores (fuente TEXT PRIMARY KEY, valor TEXT NOT NULL);
`;

function texto(v: unknown, tabla: string): string {
  if (typeof v !== 'string') throw new BaseIncompatible(`La tabla ${tabla} tiene una columna que no es texto.`);
  return v;
}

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
  const raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  let destino: string;
  try {
    const st = lstatSyncSiExiste(abs);
    // Un enlace simbólico se resuelve; si está colgante, realpathSync falla y se rechaza sin crear nada.
    destino = st === undefined ? join(realDir, basename(abs)) : realpathSync(abs);
  } catch (err) {
    throw new RutaBaseInvalida(`No se pudo abrir la base ${ruta}: ${codigoDe(err)}`);
  }
  if (destino === raiz || destino.startsWith(raiz + sep)) {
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

class Store {
  #db: DatabaseSync;
  #ruta: string;

  constructor(db: DatabaseSync, ruta: string) {
    this.#db = db;
    this.#ruta = ruta;
  }

  #filas(tabla: string): unknown[] {
    // `tabla` siempre viene de constantes de este archivo.
    return this.#db.prepare(`SELECT json FROM ${tabla} ORDER BY orden`).all().map((f) => {
      try {
        return JSON.parse(texto(f['json'], tabla)) as unknown;
      } catch (err) {
        if (err instanceof BaseIncompatible) throw err;
        throw new BaseIncompatible(`La base ${this.#ruta} tiene una fila ilegible en ${tabla}.`);
      }
    });
  }

  leerResultado(): ResultadoIntake {
    return this.#resultadoCon(this.#filas('pedidos') as Pedido[]);
  }

  #resultadoCon(pedidos: Pedido[]): ResultadoIntake {
    const [fusiones, posiblesDuplicados, derivaciones, avisos, eventos] = LISTAS.map(([t]) => this.#filas(t));
    return { pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos } as ResultadoIntake;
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

  procesarNuevos(tanda: Tanda): ResultadoEntrada[] {
    this.#db.exec('BEGIN IMMEDIATE'); // fuera del try: si está bloqueada lanza SQLITE_BUSY sin transacción abierta
    try {
      const r = this.#aplicar(tanda);
      this.#db.exec('COMMIT');
      return r;
    } catch (err) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw err;
    }
  }

  #aplicar(tanda: Tanda): ResultadoEntrada[] {
    const db = this.#db;
    const mensajes = this.#filas('mensajes') as MensajeEntrante[];
    const filasPedidos = db.prepare('SELECT id, json FROM pedidos ORDER BY orden').all();
    const jsonCrudo = new Map<string, string>();
    const idsColumna: string[] = [];
    const pedidos = filasPedidos.map((f) => {
      const id = texto(f['id'], 'pedidos');
      const json = texto(f['json'], 'pedidos');
      idsColumna.push(id);
      jsonCrudo.set(id, json);
      try {
        return JSON.parse(json) as Pedido;
      } catch {
        throw new BaseIncompatible(`La base ${this.#ruta} tiene una fila ilegible en pedidos.`);
      }
    });
    const resultado = this.#resultadoCon(pedidos);
    resultado.pedidos.forEach((p, i) => {
      const esperado = formatearId(i + 1);
      for (const id of [p.id, idsColumna[i]]) {
        if (id !== esperado) {
          throw new BaseIncompatible(`La base ${this.#ruta} tiene pedidos con IDs no contiguos (esperado ${esperado}, encontrado ${String(id)}).`);
        }
      }
    });
    const largos = LISTAS.map(([, clave]) => resultado[clave].length);

    const e = estadoInicial({ resultado, mensajes });
    const pasos = avanzar(e, tanda.mensajes);
    const r = resultadoDe(e);

    const insMensaje = db.prepare('INSERT INTO mensajes (id_origen, json) VALUES (?, ?)');
    for (const p of pasos) if (p.clase === 'procesado') insMensaje.run(p.idOrigen, JSON.stringify(p.mensaje));

    const upPedido = db.prepare('INSERT INTO pedidos (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json');
    for (const p of r.pedidos) {
      const j = JSON.stringify(p);
      if (j !== jsonCrudo.get(p.id)) upPedido.run(p.id, j);
    }

    LISTAS.forEach(([tabla, clave], i) => {
      const ins = db.prepare(`INSERT INTO ${tabla} (json) VALUES (?)`);
      for (const x of r[clave].slice(largos[i])) ins.run(JSON.stringify(x));
    });

    const errores = tanda.errores ?? [];
    const insError = db.prepare('INSERT OR IGNORE INTO errores_lectura (archivo, motivo) VALUES (?, ?)');
    for (const x of errores) insError.run(x.archivo, x.motivo);

    const upCursor = db.prepare('INSERT INTO cursores (fuente, valor) VALUES (?, ?) ON CONFLICT(fuente) DO UPDATE SET valor = excluded.valor');
    for (const [fuente, valor] of Object.entries(tanda.cursores ?? {})) upCursor.run(fuente, valor);

    return [
      ...pasos.map((p): ResultadoEntrada => (p.clase === 'procesado'
        ? { clase: 'procesado', idOrigen: p.idOrigen, pedidoId: p.pedidoId }
        : { clase: 'ya_procesado', idOrigen: p.idOrigen })),
      ...errores.map((x): ResultadoEntrada => ({ clase: 'error', archivo: x.archivo, motivo: x.motivo })),
    ];
  }

  cerrar(): void {
    this.#db.close();
  }
}
export type { Store };
