import type { EstadoPedido, Faltante } from './vocabulario.ts';
import type { UsuarioId } from './personas.ts';

// Lo que app le manda a la API de permisos por cada pedido. Las reglas que deciden con esto viven solo en api-permisos.
export interface FichaEstado {
  readonly id: string; readonly estado: EstadoPedido; readonly responsable: UsuarioId | null;
  readonly falta: readonly Faltante[]; readonly solicitantes: readonly string[];   // emails, como los da el Intake
}

export const CAMPOS_VISIBLES = ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'] as const;
export type CampoVisible = (typeof CAMPOS_VISIBLES)[number];
export const ROLES_SOBRE_PEDIDO = ['solicitante', 'otro_empleado', 'legales_responsable', 'legales_otro'] as const;
export type RolSobrePedido = (typeof ROLES_SOBRE_PEDIDO)[number];

export const ACCESOS = ['adjunto', 'entrega'] as const;
export type Acceso = (typeof ACCESOS)[number];
export const RESULTADOS_ACCESO = ['permitido', 'denegado'] as const;
export type ResultadoAcceso = (typeof RESULTADOS_ACCESO)[number];

// Lo que la API de permisos responde por cada pedido visible. Nunca datos de la ficha.
export interface DecisionVisible {
  readonly id: string;
  readonly rol: RolSobrePedido;                 // nunca otro_empleado
  readonly campos: readonly CampoVisible[];     // no vacío
}
