import type { AccionIntake, Canal, MotivoFusion, TipoConocido, TipoPedido } from './vocabulario.ts';
import type { Cursor, EstadoGestor, Faltante, HechoPermisos, NombreCampo, Ruta, SinContenido, UsuarioId } from '../../../contrato/src/index.ts';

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

export type Hecho = HechoIntake | HechoGestor | HechoPermisos;
