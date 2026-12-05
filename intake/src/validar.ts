import type { Campos, NombreCampo, TipoPedido } from './tipos.ts';

// Campos mínimos por tipo (Q2, supuesto a validar con Legales). El orden importa.
export const CAMPOS_MINIMOS: Readonly<Record<TipoPedido, readonly NombreCampo[]>> = {
  nda: ['contraparte', 'proposito'],
  proveedor: ['contraparte', 'proposito', 'objeto_servicio', 'plazo'],
  revision_documento: ['contraparte', 'proposito', 'documento_adjunto'],
  desconocido: ['tipo'],
};

export function camposFaltantes(tipo: TipoPedido, campos: Campos, cantidadAdjuntos: number): NombreCampo[] {
  const faltantes: NombreCampo[] = [];
  for (const nombre of CAMPOS_MINIMOS[tipo]) {
    if (nombre === 'tipo') {
      faltantes.push(nombre);
    } else if (nombre === 'documento_adjunto') {
      if (cantidadAdjuntos === 0) faltantes.push(nombre);
    } else {
      const valor = campos[nombre];
      if (valor === undefined || valor.trim() === '') faltantes.push(nombre);
    }
  }
  return faltantes;
}
