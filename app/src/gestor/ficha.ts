import { normalizarFaltantes } from '../contrato/index.ts';
import type { EstadoIntake, Faltante, FichaEstado, HechoIntake, PedidoGestor } from '../contrato/index.ts';

export interface DatosIntake {
  readonly estado: EstadoIntake | 'derivado'; readonly falta: readonly Faltante[]; readonly solicitantes: readonly string[];
}

const agregar = (xs: readonly string[], s: string): readonly string[] =>
  xs.some((x) => x.toLowerCase() === s.toLowerCase()) ? [...xs] : [...xs, s];

export function conHechoIntake(previo: DatosIntake | undefined, h: HechoIntake): DatosIntake | undefined {
  if (h.accion === 'mensaje_asociado' || h.accion === 'posible_duplicado') return previo;
  const base: DatosIntake = previo ?? { estado: 'recibido', falta: [], solicitantes: [] };
  switch (h.accion) {
    case 'pedido_creado':
      return { estado: 'recibido', falta: [], solicitantes: agregar(base.solicitantes, h.solicitante) };
    case 'solicitante_agregado':
      return { ...base, solicitantes: agregar(base.solicitantes, h.solicitante) };
    case 'pedido_incompleto':
      if (base.estado === 'derivado') return base;
      return { ...base, estado: 'incompleto', falta: normalizarFaltantes(h.faltan) };
    case 'datos_completados': {
      if (base.estado === 'derivado') return base;
      const falta = base.falta.filter((f) => !h.completados.includes(f));
      return { ...base, estado: falta.length > 0 ? 'incompleto' : 'recibido', falta };
    }
    case 'derivado_a_triage':
      return { ...base, estado: 'derivado' };
  }
}

export function armarFicha(id: string, pedido: PedidoGestor | undefined, intake: DatosIntake | undefined): FichaEstado | undefined {
  if (pedido === undefined && intake === undefined) return undefined;
  const estado = pedido !== undefined
    ? pedido.estado
    : intake?.estado === 'derivado' ? 'en_triage' : intake?.estado ?? 'recibido';
  const falta = pedido !== undefined ? pedido.falta : intake?.falta ?? [];
  return {
    id,
    estado,
    responsable: pedido !== undefined && 'responsable' in pedido ? pedido.responsable : null,
    falta: [...falta],
    solicitantes: [...(intake?.solicitantes ?? [])],
  };
}
