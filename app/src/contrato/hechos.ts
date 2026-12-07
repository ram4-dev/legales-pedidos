import type { AccionIntake, Canal, EstadoGestor, Faltante, MotivoFusion, NombreCampo, Ruta, TipoConocido, TipoPedido } from './vocabulario.ts';
import type { UsuarioId } from './usuarios.ts';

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

interface BaseIntake extends SinContenido { readonly id: Cursor; readonly origen: 'intake'; readonly en: string; readonly pedidoId: string }
export type HechoIntake = BaseIntake & (
  | { readonly accion: 'pedido_creado'; readonly canal: Canal; readonly tipo: TipoPedido; readonly solicitante: string }
  | { readonly accion: 'mensaje_asociado'; readonly canal: Canal; readonly solicitante: string; readonly motivo: MotivoFusion; readonly confianza: number }   // solicitante: quien mandó el mensaje
  | { readonly accion: 'solicitante_agregado'; readonly solicitante: string; readonly motivo: MotivoFusion; readonly confianza: number }
  | { readonly accion: 'pedido_incompleto'; readonly faltan: readonly NombreCampo[] }
  | { readonly accion: 'datos_completados'; readonly motivo: MotivoFusion; readonly completados: readonly NombreCampo[] }
  | { readonly accion: 'derivado_a_triage'; readonly tipo: TipoConocido }
  | { readonly accion: 'posible_duplicado'; readonly candidato: string; readonly confianza: number });

export type ClaveHechoIntake =
  | 'id' | 'origen' | 'en' | 'pedidoId' | 'accion'
  | 'canal' | 'tipo' | 'solicitante' | 'motivo' | 'confianza' | 'faltan' | 'completados' | 'candidato';

const BASE_INTAKE = ['id', 'origen', 'en', 'pedidoId', 'accion'] as const satisfies readonly ClaveHechoIntake[];
// Claves exactas de cada acción, base incluida. La usan los tests de privacidad del Intake y de los datos ficticios.
export const CLAVES_HECHO_INTAKE: Readonly<Record<AccionIntake, readonly ClaveHechoIntake[]>> = {
  pedido_creado: [...BASE_INTAKE, 'canal', 'tipo', 'solicitante'],
  mensaje_asociado: [...BASE_INTAKE, 'canal', 'solicitante', 'motivo', 'confianza'],
  solicitante_agregado: [...BASE_INTAKE, 'solicitante', 'motivo', 'confianza'],
  pedido_incompleto: [...BASE_INTAKE, 'faltan'],
  datos_completados: [...BASE_INTAKE, 'motivo', 'completados'],
  derivado_a_triage: [...BASE_INTAKE, 'tipo'],
  posible_duplicado: [...BASE_INTAKE, 'candidato', 'confianza'],
};

export type Actor =
  | { readonly clase: 'usuario'; readonly id: UsuarioId }
  | { readonly clase: 'modulo'; readonly modulo: 'gestor' | 'triage' };
export type CambioGestor =
  | { readonly accion: 'ingresado'; readonly tipo: TipoConocido }
  | { readonly accion: 'ruta_asignada'; readonly ruta: Ruta }
  | { readonly accion: 'tomado' } | { readonly accion: 'escalado' }
  | { readonly accion: 'datos_pedidos'; readonly faltan: readonly Faltante[] }
  | { readonly accion: 'version_subida' } | { readonly accion: 'listo' } | { readonly accion: 'completado' };
export type DatosHechoGestor = SinContenido & {
  readonly origen: 'gestor'; readonly en: string; readonly pedidoId: string; readonly requestId: string;
  readonly actor: Actor; readonly de: EstadoGestor | null; readonly a: EstadoGestor;
} & CambioGestor;
export type HechoGestor = { readonly id: Cursor } & DatosHechoGestor;   // el id lo pone quien persiste

export type CambioPermisos =
  | { readonly accion: 'acceso_permitido' | 'acceso_denegado'; readonly pedidoId: string; readonly cantidad?: never }
  | { readonly accion: 'listado'; readonly cantidad: number; readonly pedidoId?: never };   // cantidad = decisiones devueltas; sin ID de pedido
export type DatosHechoPermisos = SinContenido & { readonly usuario: UsuarioId | null } & CambioPermisos;   // lo que elige quien registra
export type HechoPermisos = { readonly id: Cursor; readonly origen: 'permisos'; readonly en: string } & DatosHechoPermisos;
export type Hecho = HechoIntake | HechoGestor | HechoPermisos;
