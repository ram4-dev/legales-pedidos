import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import type { EventoAuditoria, MensajeEntrante, Parecido, Pedido, ResultadoIntake } from './tipos.ts';
import type { Listas, Repo } from './intake.ts';   // solo tipos: intake.ts importa este archivo
import { palabras, textoDe } from './normalizar.ts';

export class BaseIncompatible extends Error { override name = 'BaseIncompatible'; }

export const VERSION = 2;

// Tabla -> clave de ResultadoIntake. Los nombres de tabla salen de esta constante, nunca de la entrada.
export const LISTAS = [
  ['fusiones', 'fusiones'],
  ['posibles_duplicados', 'posiblesDuplicados'],
  ['derivaciones', 'derivaciones'],
  ['avisos', 'avisos'],
  ['eventos', 'eventos'],
] as const satisfies readonly (readonly [string, keyof Listas])[];

const TABLA: Readonly<Record<keyof Listas, string>> = Object.fromEntries(LISTAS.map(([t, k]) => [k, t])) as Record<keyof Listas, string>;

// mensaje_palabras y pedido_adjuntos son índices para buscar candidatos a duplicado sin leer todo:
// las palabras de cada mensaje (las mismas que usa el Jaccard) y los sha256 de los adjuntos de cada pedido.
export const ESQUEMA = `
  CREATE TABLE mensajes (
    orden INTEGER PRIMARY KEY, id_origen TEXT NOT NULL UNIQUE, pedido_id TEXT NOT NULL,
    cantidad_palabras INTEGER NOT NULL, json TEXT NOT NULL
  );
  CREATE INDEX mensajes_por_pedido ON mensajes (pedido_id, orden);
  CREATE TABLE mensaje_palabras (palabra TEXT NOT NULL, mensaje INTEGER NOT NULL, PRIMARY KEY (palabra, mensaje)) WITHOUT ROWID;
  CREATE TABLE pedidos  (orden INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
  CREATE TABLE pedido_adjuntos (sha256 TEXT NOT NULL, pedido_id TEXT NOT NULL, PRIMARY KEY (sha256, pedido_id)) WITHOUT ROWID;
  CREATE TABLE fusiones            (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE posibles_duplicados (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE derivaciones        (orden INTEGER PRIMARY KEY, pedido_id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
  CREATE TABLE avisos              (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE eventos             (orden INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE errores_lectura (orden INTEGER PRIMARY KEY, archivo TEXT NOT NULL, motivo TEXT NOT NULL, UNIQUE (archivo, motivo));
  CREATE TABLE cursores (fuente TEXT PRIMARY KEY, valor TEXT NOT NULL);
`;

export function formatearId(n: number): string {
  return `P-${String(n).padStart(4, '0')}`;
}

export function abrirBaseEnMemoria(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`${ESQUEMA} PRAGMA user_version = ${VERSION};`);
  return db;
}

export function texto(v: unknown, tabla: string): string {
  if (typeof v !== 'string') throw new BaseIncompatible(`La tabla ${tabla} tiene una columna que no es texto.`);
  return v;
}

function parsear(v: unknown, tabla: string, ruta: string): unknown {
  const t = texto(v, tabla);
  try {
    return JSON.parse(t) as unknown;
  } catch {
    throw new BaseIncompatible(`La base ${ruta} tiene una fila ilegible en ${tabla}.`);
  }
}

export function filas(db: DatabaseSync, tabla: string, ruta: string): unknown[] {
  // `tabla` siempre viene de constantes de este archivo.
  return db.prepare(`SELECT json FROM ${tabla} ORDER BY orden`).all().map((f) => parsear(f['json'], tabla, ruta));
}

// El resultado completo, para el reporte. El procesamiento no lo usa.
export function leerResultado(db: DatabaseSync, ruta: string): ResultadoIntake {
  const pedidos = filas(db, 'pedidos', ruta);
  const [fusiones, posiblesDuplicados, derivaciones, avisos, eventos] = LISTAS.map(([t]) => filas(db, t, ruta));
  return { pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos } as ResultadoIntake;
}

// Para el canal de hechos (solo lectura). 0 si no hay eventos.
export function ultimoOrdenEventos(db: DatabaseSync): number {
  return Number(db.prepare('SELECT coalesce(max(orden), 0) AS n FROM eventos').get()?.['n'] ?? 0);
}

// Eventos con orden > desde, en orden. Un JSON ilegible es BaseIncompatible.
export function eventosDesde(db: DatabaseSync, desde: number, ruta: string): { orden: number; evento: EventoAuditoria }[] {
  return db.prepare('SELECT orden, json FROM eventos WHERE orden > ? ORDER BY orden').all(desde)
    .map((f) => ({ orden: Number(f['orden']), evento: parsear(f['json'], 'eventos', ruta) as EventoAuditoria }));
}

export class RepoSqlite implements Repo {
  #db: DatabaseSync;
  #ruta: string;
  #sentencias = new Map<string, StatementSync>();

  constructor(db: DatabaseSync, ruta = ':memory:') {
    this.#db = db;
    this.#ruta = ruta;
  }

  #s(sql: string): StatementSync {
    let s = this.#sentencias.get(sql);
    if (s === undefined) {
      s = this.#db.prepare(sql);
      this.#sentencias.set(sql, s);
    }
    return s;
  }

  existeMensaje(idOrigen: string): boolean {
    return this.#s('SELECT 1 FROM mensajes WHERE id_origen = ?').get(idOrigen) !== undefined;
  }

  guardarMensaje(m: MensajeEntrante, pedidoId: string): void {
    const ps = palabras(textoDe(m));
    const { lastInsertRowid: orden } = this.#s('INSERT INTO mensajes (id_origen, pedido_id, cantidad_palabras, json) VALUES (?, ?, ?, ?)')
      .run(m.idOrigen, pedidoId, ps.size, JSON.stringify(m));
    const ins = this.#s('INSERT INTO mensaje_palabras (palabra, mensaje) VALUES (?, ?)');
    for (const p of ps) ins.run(p, orden);
  }

  mensajesDe(pedidoId: string): MensajeEntrante[] {
    return this.#s('SELECT json FROM mensajes WHERE pedido_id = ? ORDER BY orden').all(pedidoId)
      .map((f) => parsear(f['json'], 'mensajes', this.#ruta) as MensajeEntrante);
  }

  pedido(id: string): Pedido | undefined {
    const f = this.#s('SELECT json FROM pedidos WHERE id = ?').get(id);
    return f === undefined ? undefined : parsear(f['json'], 'pedidos', this.#ruta) as Pedido;
  }

  guardarPedido(p: Pedido): void {
    this.#s('INSERT INTO pedidos (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json')
      .run(p.id, JSON.stringify(p));
    const ins = this.#s('INSERT OR IGNORE INTO pedido_adjuntos (sha256, pedido_id) VALUES (?, ?)');
    for (const a of p.adjuntos) ins.run(a.sha256, p.id);
  }

  // Los IDs son contiguos (store.ts lo verifica antes de cada tanda): el siguiente es el último orden + 1.
  siguienteId(): string {
    const f = this.#s('SELECT coalesce(max(orden), 0) AS n FROM pedidos').get();
    return formatearId(Number(f?.['n'] ?? 0) + 1);
  }

  fueDerivado(pedidoId: string): boolean {
    return this.#s('SELECT 1 FROM derivaciones WHERE pedido_id = ?').get(pedidoId) !== undefined;
  }

  agregar<K extends keyof Listas>(lista: K, x: Listas[K]): void {
    const tabla = TABLA[lista];
    if (lista === 'derivaciones') {
      this.#s(`INSERT INTO ${tabla} (pedido_id, json) VALUES (?, ?)`).run((x as Listas['derivaciones']).pedidoId, JSON.stringify(x));
    } else {
      this.#s(`INSERT INTO ${tabla} (json) VALUES (?)`).run(JSON.stringify(x));
    }
  }

  pedidoDeHilo(ids: readonly string[]): string | undefined {
    if (ids.length === 0) return undefined;
    const f = this.#s(`
      SELECT p.id FROM mensajes m JOIN pedidos p ON p.id = m.pedido_id
      WHERE m.id_origen IN (SELECT value FROM json_each(?))
      ORDER BY p.orden LIMIT 1`).get(JSON.stringify(ids));
    return f === undefined ? undefined : texto(f['id'], 'pedidos');
  }

  parecidos(ps: ReadonlySet<string>, hashes: ReadonlySet<string>): Parecido[] {
    const porPedido = new Map<string, { orden: number; jaccard: number; adjunto: boolean }>();
    const fila = (id: string, orden: number) => {
      let x = porPedido.get(id);
      if (x === undefined) {
        x = { orden, jaccard: 0, adjunto: false };
        porPedido.set(id, x);
      }
      return x;
    };
    if (ps.size > 0) {
      // Por mensaje: cuántas palabras comparte con el candidato. El Jaccard se calcula acá con los mismos enteros.
      const comunes = this.#s(`
        SELECT m.pedido_id AS pedido, p.orden AS orden, m.cantidad_palabras AS n, c.comunes AS comunes
        FROM (
          SELECT mensaje, count(*) AS comunes FROM mensaje_palabras
          WHERE palabra IN (SELECT value FROM json_each(?)) GROUP BY mensaje
        ) c
        JOIN mensajes m ON m.orden = c.mensaje
        JOIN pedidos p ON p.id = m.pedido_id`).all(JSON.stringify([...ps]));
      for (const f of comunes) {
        const c = Number(f['comunes']);
        const j = c / (ps.size + Number(f['n']) - c);
        const x = fila(texto(f['pedido'], 'mensajes'), Number(f['orden']));
        if (j > x.jaccard) x.jaccard = j;
      }
    }
    if (hashes.size > 0) {
      const conAdjunto = this.#s(`
        SELECT a.pedido_id AS pedido, p.orden AS orden FROM pedido_adjuntos a JOIN pedidos p ON p.id = a.pedido_id
        WHERE a.sha256 IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...hashes]));
      for (const f of conAdjunto) fila(texto(f['pedido'], 'pedido_adjuntos'), Number(f['orden'])).adjunto = true;
    }
    return [...porPedido].sort(([, a], [, b]) => a.orden - b.orden)
      .map(([pedidoId, x]) => ({ pedidoId, jaccard: x.jaccard, adjunto: x.adjunto }));
  }
}
