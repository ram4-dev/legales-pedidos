import type { DetallePedido, FichaEstado, PedidoGestor, VersionDocumento } from '../../../app/src/contrato/index.ts';
import type { Pedido as PedidoIntake } from '../../../app/src/intake/tipos.ts';

// Únicos lugares de src/servidor que leen `.campos` o `.adjuntos` de un pedido del Intake.
export function fichaDe(i: PedidoIntake, g: PedidoGestor | undefined): FichaEstado {
  if (g === undefined) return { id: i.id, estado: i.estado, responsable: null, falta: i.faltantes, solicitantes: i.solicitantes };
  return { id: i.id, estado: g.estado, responsable: 'responsable' in g ? g.responsable : null, falta: g.falta, solicitantes: i.solicitantes };
}

// Nombres de los adjuntos de un mensaje, para el buzón simulado de quien lo mandó.
export const nombresDeAdjuntos = (m: { readonly adjuntos: readonly { readonly nombre: string }[] }): readonly string[] => m.adjuntos.map((a) => a.nombre);

// Un adjunto del pedido por posición: la misma que devuelve detalleDe.
export const adjuntoDelPedido = (i: PedidoIntake, indice: number): PedidoIntake['adjuntos'][number] | undefined => i.adjuntos[indice];

export function detalleDe(i: PedidoIntake, versiones: readonly VersionDocumento[]): DetallePedido {
  return {
    contenido: { campos: { ...i.campos }, versiones },
    adjuntos: i.adjuntos.map(({ nombre, tipoMime, bytes }) => ({ nombre, tipoMime, bytes })),
  };
}
