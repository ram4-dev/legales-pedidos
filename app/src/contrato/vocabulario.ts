import { NOMBRES_CAMPO } from '../../../contrato/src/index.ts';
import type { EstadoGestor, Faltante, Ruta } from '../../../contrato/src/index.ts';

export const CANALES = ['correo', 'chat'] as const;
export type Canal = (typeof CANALES)[number];
export const TIPOS_PEDIDO = ['nda', 'proveedor', 'revision_documento', 'desconocido'] as const;
export type TipoPedido = (typeof TIPOS_PEDIDO)[number];
export type TipoConocido = Exclude<TipoPedido, 'desconocido'>;
export const MOTIVOS_FUSION = ['hilo', 'id_en_asunto', 'duplicado'] as const;   // id_en_asunto cubre asunto o texto
export type MotivoFusion = (typeof MOTIVOS_FUSION)[number];
export const ACCIONES_INTAKE = [
  'pedido_creado', 'mensaje_asociado', 'solicitante_agregado', 'pedido_incompleto',
  'datos_completados', 'derivado_a_triage', 'posible_duplicado',
] as const;
export type AccionIntake = (typeof ACCIONES_INTAKE)[number];

export const ESTADOS_EN_RUTA = ['en_plantilla', 'en_redaccion', 'en_revision_especializada'] as const;
export type EstadoEnRuta = (typeof ESTADOS_EN_RUTA)[number];
export const RUTA_DE: Readonly<Record<EstadoEnRuta, Ruta>> = {
  en_plantilla: 'plantilla', en_redaccion: 'redaccion', en_revision_especializada: 'revision_especializada',
};
export const ESTADO_DE: Readonly<Record<Ruta, EstadoEnRuta>> = {
  plantilla: 'en_plantilla', redaccion: 'en_redaccion', revision_especializada: 'en_revision_especializada',
};

export function esEstadoEnRuta(e: EstadoGestor): e is EstadoEnRuta {
  return (ESTADOS_EN_RUTA as readonly EstadoGestor[]).includes(e);
}

// Sin repetidos y en el orden de NOMBRES_CAMPO. Devuelve un array nuevo.
export function normalizarFaltantes(xs: readonly Faltante[]): readonly Faltante[] {
  return NOMBRES_CAMPO.filter((n) => xs.includes(n));
}
