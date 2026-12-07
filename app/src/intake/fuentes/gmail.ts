import type { ResultadoEntrada, Store } from '../store.ts';   // solo tipos: no carga la base
import type { ErrorLectura, MensajeEntrante } from '../tipos.ts';
import { ErrorDeLectura, leerCorreo } from '../lectores/correo.ts';

export const FUENTE = 'gmail';
export const TOPE_RECIENTES = 500;
export class HistorialVencido extends Error { override name = 'HistorialVencido'; }
export class ImportacionConCursor extends Error {
  override name = 'ImportacionConCursor';
  constructor() { super('--importar solo vale en la primera corrida: la base ya tiene cursor de gmail.'); }
}
export interface PaginaHistorial { ids: string[]; historyId: string; siguiente?: string }
export interface MensajeRaw { id: string; labelIds: string[]; raw: string }   // raw: base64url, como lo da Gmail
export interface ClienteGmail {
  historyIdActual(): Promise<string>;                                   // users.getProfile
  historial(desde: string, pagina?: string): Promise<PaginaHistorial>;  // users.history.list; 404 => HistorialVencido
  recientes(cota: number): Promise<{ ids: string[]; hayMas: boolean }>; // users.messages.list labelIds=INBOX
  mensajeRaw(id: string): Promise<MensajeRaw | null>;                   // users.messages.get format=raw; 404 => null
}
export type Destino = Pick<Store, 'leerCursor' | 'procesarNuevos'>;
export interface InformeTanda {
  modo: 'inicial' | 'incremental' | 'resincronizacion' | 'importacion';
  desde: string | null;           // cursor leído al empezar
  hasta: string;                  // historyId guardado (o el mismo desde si no se escribió)
  omitidos: number;
  hayMas: boolean;                // la resincronización o importación llegó al tope
  entradas: ResultadoEntrada[];   // las de procesarNuevos; [] si no se escribió
}

// Baja cada id una vez, en serie y en orden de primera aparición. Lo que no está en Recibidos
// (o ya no existe) se omite; lo ilegible queda como error de lectura sin frenar la tanda.
async function leerIds(c: ClienteGmail, ids: readonly string[]): Promise<{ mensajes: MensajeEntrante[]; errores: ErrorLectura[]; omitidos: number }> {
  const mensajes: MensajeEntrante[] = [];
  const errores: ErrorLectura[] = [];
  let omitidos = 0;
  for (const id of new Set(ids)) {
    const m = await c.mensajeRaw(id);
    if (m === null || !m.labelIds.includes('INBOX')) {
      omitidos += 1;
      continue;
    }
    const archivo = `gmail:${m.id}`;
    try {
      mensajes.push(await leerCorreo(archivo, Buffer.from(m.raw, 'base64url')));
    } catch (e) {
      if (!(e instanceof ErrorDeLectura)) throw e;
      errores.push({ archivo, motivo: e.motivo });
    }
  }
  return { mensajes, errores, omitidos };
}

// Una corrida = una tanda: mensajes y cursor se guardan juntos en un solo procesarNuevos.
// Cualquier excepción (salvo el historial vencido) sale sin escribir, así que el cursor no se mueve.
export async function sincronizar(c: ClienteGmail, d: Destino, op: { importar?: number } = {}): Promise<InformeTanda> {
  const desde = d.leerCursor(FUENTE);
  if (desde !== null && op.importar !== undefined) throw new ImportacionConCursor();
  if (desde === null && op.importar === undefined) {
    const hasta = await c.historyIdActual();
    const entradas = d.procesarNuevos({ mensajes: [], cursores: { [FUENTE]: hasta } });
    return { modo: 'inicial', desde, hasta, omitidos: 0, hayMas: false, entradas };
  }
  if (desde !== null) {
    const ids: string[] = [];
    let hasta = desde;
    let pagina: string | undefined;
    let vencido = false;
    try {
      do {
        const p = await c.historial(desde, pagina);
        ids.push(...p.ids);
        hasta = p.historyId;
        pagina = p.siguiente;
      } while (pagina !== undefined);
    } catch (e) {
      if (!(e instanceof HistorialVencido)) throw e;
      vencido = true;
    }
    if (!vencido) {
      const l = await leerIds(c, ids);
      const nada = l.mensajes.length === 0 && l.errores.length === 0 && hasta === desde;
      const entradas = nada ? [] : d.procesarNuevos({ mensajes: l.mensajes, errores: l.errores, cursores: { [FUENTE]: hasta } });
      return { modo: 'incremental', desde, hasta, omitidos: l.omitidos, hayMas: false, entradas };
    }
  }
  // Resincronización o importación: el historyId se toma ANTES de listar, para no perder lo que llegue mientras.
  const hasta = await c.historyIdActual();
  const r = await c.recientes(Math.min(op.importar ?? TOPE_RECIENTES, TOPE_RECIENTES));
  const l = await leerIds(c, r.ids);
  const entradas = d.procesarNuevos({ mensajes: l.mensajes, errores: l.errores, cursores: { [FUENTE]: hasta } });
  return { modo: desde === null ? 'importacion' : 'resincronizacion', desde, hasta, omitidos: l.omitidos, hayMas: r.hayMas, entradas };
}
