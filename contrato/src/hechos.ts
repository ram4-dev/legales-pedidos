import type { UsuarioId } from './personas.ts';

export const ORIGENES = ['intake', 'gestor', 'permisos'] as const;
export type Origen = (typeof ORIGENES)[number];
export type Cursor = string;   // `${Origen}:${n}`, n entero ≥ 1. Opaco para quien lee

// Lanza RangeError si n no es un entero seguro ≥ 1: es un error del productor, no un resultado de dominio.
export function cursor(origen: Origen, n: number): Cursor {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(`El número de cursor tiene que ser un entero seguro ≥ 1 (recibido ${String(n)}).`);
  return `${origen}:${n}`;
}

// Acepta solo /^<origen>:[1-9][0-9]*$/ con un entero seguro. Si no, undefined.
export function numeroDeCursor(origen: Origen, c: Cursor): number | undefined {
  const prefijo = `${origen}:`;
  if (!c.startsWith(prefijo)) return undefined;
  const resto = c.slice(prefijo.length);
  if (!/^[1-9][0-9]*$/.test(resto)) return undefined;
  const n = Number(resto);
  return Number.isSafeInteger(n) ? n : undefined;
}

export type LecturaHechos<H> =
  | { readonly clase: 'ok'; readonly hechos: readonly H[]; readonly cursor: Cursor | null }   // cursor: id del último; sin novedades, el que se pasó
  | { readonly clase: 'cursor_invalido' };                                                    // mal formado, de otro origen o posterior al último
export interface FuenteHechos<H> { leerDesde(desde: Cursor | null): Promise<LecturaHechos<H>> }

export interface SinContenido {
  asunto?: never; cuerpo?: never; campos?: never; adjuntos?: never; texto?: never; idOrigen?: never;
}
export const CLAVES_CONTENIDO = ['asunto', 'cuerpo', 'campos', 'adjuntos', 'texto', 'idOrigen'] as const satisfies readonly (keyof SinContenido)[];

export type CambioPermisos =
  | { readonly accion: 'acceso_permitido' | 'acceso_denegado'; readonly pedidoId: string; readonly cantidad?: never }
  | { readonly accion: 'listado'; readonly cantidad: number; readonly pedidoId?: never };   // cantidad = decisiones devueltas; sin ID de pedido
export type DatosHechoPermisos = SinContenido & { readonly usuario: UsuarioId | null } & CambioPermisos;   // lo que elige quien registra
export type HechoPermisos = { readonly id: Cursor; readonly origen: 'permisos'; readonly en: string } & DatosHechoPermisos;
