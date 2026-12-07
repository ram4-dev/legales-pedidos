import { ACCIONES_INTAKE, ORIGENES, numeroDeCursor } from '../contrato/index.ts';
import type { Cursor, FuenteHechos, Hecho, HechoGestor, HechoIntake, HechoPermisos, Origen } from '../contrato/index.ts';

export type HechoDe = { intake: HechoIntake; gestor: HechoGestor; permisos: HechoPermisos };
export type Fuentes<O extends Origen> = { readonly [K in O]: FuenteHechos<HechoDe[K]> };
export type Cursores<O extends Origen> = { readonly [K in O]: Cursor | null };
export type Leidos<O extends Origen> = { readonly [K in O]: readonly HechoDe[K][] };

export type ResultadoSync =
  | { readonly clase: 'ok'; readonly nuevos: number }
  | { readonly clase: 'cursor_invalido'; readonly origen: Origen }
  | { readonly clase: 'hecho_invalido'; readonly origen: Origen };

export type Lectura<O extends Origen> =
  | { readonly clase: 'ok'; readonly hechos: Leidos<O>; readonly cursores: Cursores<O> }
  | { readonly clase: 'cursor_invalido'; readonly origen: Origen }
  | { readonly clase: 'hecho_invalido'; readonly origen: Origen };

const ACCIONES_GESTOR: Readonly<Record<HechoGestor['accion'], null>> = {
  ingresado: null, ruta_asignada: null, tomado: null, escalado: null, datos_pedidos: null, version_subida: null, listo: null, completado: null,
};
const ACCIONES_PERMISOS: Readonly<Record<HechoPermisos['accion'], null>> = { acceso_permitido: null, acceso_denegado: null, listado: null };

function accionValida(origen: Origen, accion: unknown): boolean {
  if (typeof accion !== 'string') return false;
  switch (origen) {
    case 'intake': return (ACCIONES_INTAKE as readonly string[]).includes(accion);
    case 'gestor': return Object.hasOwn(ACCIONES_GESTOR, accion);
    case 'permisos': return Object.hasOwn(ACCIONES_PERMISOS, accion);
  }
}

// Valida lo que el módulo necesita para ordenar y deduplicar: origen, id, fecha y acción. No mira los demás campos.
function esValido(origen: Origen, hecho: unknown): boolean {
  if (typeof hecho !== 'object' || hecho === null) return false;
  const h = hecho as Record<string, unknown>;
  if (h['origen'] !== origen) return false;
  const id = h['id'];
  if (typeof id !== 'string' || numeroDeCursor(origen, id) === undefined) return false;
  const en = h['en'];
  if (typeof en !== 'string' || !Number.isFinite(Date.parse(en))) return false;
  return accionValida(origen, h['accion']);
}

export async function leerNuevos<O extends Origen>(f: Fuentes<O>, origenes: readonly O[], desde: Cursores<O>): Promise<Lectura<O>> {
  const hechos: Partial<Record<Origen, readonly Hecho[]>> = {};
  const cursores: Partial<Record<Origen, Cursor | null>> = {};
  for (const origen of origenes) {
    const r = await f[origen].leerDesde(desde[origen]);
    if (r.clase === 'cursor_invalido') return { clase: 'cursor_invalido', origen };
    for (const h of r.hechos) {
      if (!esValido(origen, h)) return { clase: 'hecho_invalido', origen };
    }
    hechos[origen] = r.hechos;
    cursores[origen] = r.cursor;
  }
  return { clase: 'ok', hechos: hechos as Leidos<O>, cursores: cursores as Cursores<O> };
}

export function claveDeHecho(h: Hecho): string {
  return h.origen === 'gestor' ? `gestor|${h.pedidoId}|${h.requestId}` : h.id;
}

function partesDeCursor(id: Cursor): { readonly origen: number; readonly n: number } {
  const corte = id.indexOf(':');
  return { origen: (ORIGENES as readonly string[]).indexOf(id.slice(0, corte)), n: Number(id.slice(corte + 1)) };
}

export function compararHechos(a: { readonly en: string; readonly id: Cursor }, b: { readonly en: string; readonly id: Cursor }): number {
  const porInstante = Date.parse(a.en) - Date.parse(b.en);
  if (porInstante !== 0) return porInstante;
  const pa = partesDeCursor(a.id);
  const pb = partesDeCursor(b.id);
  if (pa.origen !== pb.origen) return pa.origen - pb.origen;
  return pa.n - pb.n;
}

export function unaALaVez<R>(f: () => Promise<R>): () => Promise<R> {
  let enCurso: Promise<R> | null = null;
  return () => {
    if (enCurso !== null) return enCurso;
    const promesa: Promise<R> = f().finally(() => { enCurso = null; });
    enCurso = promesa;
    return promesa;
  };
}
