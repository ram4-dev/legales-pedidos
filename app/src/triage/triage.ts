import type { ComandoGestor, HechoIntake, Ruta, TipoConocido } from '../contrato/index.ts';

export type SiNo = 'si' | 'no';
export interface Criterios {
  readonly plantillaAprobada: SiNo; readonly cambiosContraparte: SiNo; readonly revisionEspecializada: SiNo;
}

// Supuesto a validar con Legales (docs/decisiones.md, «Falta validar»): cambiar acá cambia la ruta.
export const CRITERIOS_POR_TIPO: Readonly<Record<TipoConocido, Criterios>> = {
  nda:                { plantillaAprobada: 'si', cambiosContraparte: 'no', revisionEspecializada: 'no' },
  proveedor:          { plantillaAprobada: 'no', cambiosContraparte: 'no', revisionEspecializada: 'no' },
  revision_documento: { plantillaAprobada: 'no', cambiosContraparte: 'si', revisionEspecializada: 'si' },
};

export function rutaPara(c: Criterios): Ruta {
  if (c.revisionEspecializada === 'si') return 'revision_especializada';
  if (c.plantillaAprobada === 'si' && c.cambiosContraparte === 'no') return 'plantilla';
  return 'redaccion';
}

export function comandosDeTriage(h: HechoIntake): readonly ComandoGestor[] {
  if (h.accion !== 'derivado_a_triage') return [];
  return [
    { tipo: 'ingresar', requestId: h.id, pedidoId: h.pedidoId, tipoPedido: h.tipo },
    { tipo: 'asignar_ruta', requestId: `triage:${h.id}`, pedidoId: h.pedidoId, ruta: rutaPara(CRITERIOS_POR_TIPO[h.tipo]) },
  ];
}
