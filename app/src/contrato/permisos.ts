import type { EstadoPedido, Faltante } from './vocabulario.ts';
import type { Usuario, UsuarioId } from './usuarios.ts';

export interface FichaEstado {
  readonly id: string; readonly estado: EstadoPedido; readonly responsable: UsuarioId | null;
  readonly falta: readonly Faltante[]; readonly solicitantes: readonly string[];   // emails, como los da el Intake
}
export interface LecturaEstado { ficha(pedidoId: string): Promise<FichaEstado | undefined> }   // la implementa #21, la consume #22

export const CAMPOS_VISIBLES = ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'] as const;
export type CampoVisible = (typeof CAMPOS_VISIBLES)[number];
export const ROLES_SOBRE_PEDIDO = ['solicitante', 'otro_empleado', 'legales_responsable', 'legales_otro'] as const;
export type RolSobrePedido = (typeof ROLES_SOBRE_PEDIDO)[number];

export const QUE_VE: Readonly<Record<RolSobrePedido, readonly CampoVisible[]>> = {
  solicitante: ['estado', 'responsable', 'falta'],
  otro_empleado: [],
  legales_responsable: ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'],
  legales_otro: ['estado', 'responsable', 'falta'],
};

// 1) legales y f.responsable === u.id -> legales_responsable (solo el responsable actual)
// 2) legales -> legales_otro
// 3) f.solicitantes incluye u.email (comparando en minúsculas), cualquier rol -> solicitante
// 4) si no -> otro_empleado
export function rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido {
  if (u.rol === 'legales') return f.responsable === u.id ? 'legales_responsable' : 'legales_otro';
  const email = u.email.toLowerCase();
  if (f.solicitantes.some((s) => s.toLowerCase() === email)) return 'solicitante';
  return 'otro_empleado';
}

// u o f undefined -> [] (404 indistinguible, niega por defecto). Si no, QUE_VE[rolSobre(u, f)].
export function camposVisibles(u: Usuario | undefined, f: FichaEstado | undefined): readonly CampoVisible[] {
  if (u === undefined || f === undefined) return [];
  return QUE_VE[rolSobre(u, f)];
}
