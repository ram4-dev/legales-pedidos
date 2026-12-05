import type { TipoConocido, TipoPedido } from './tipos.ts';
import { normalizarTexto } from './normalizar.ts';

// Señales sobre texto ya normalizado (sin acentos, minúsculas). Sin flags `g` ni `y`.
export const SEÑALES: Readonly<Record<TipoConocido, readonly RegExp[]>> = {
  nda: [/\bnda\b/, /confidencialidad/],
  proveedor: [/\bproveedor/, /contrato de (servicio|suministro)/],
  revision_documento: [
    /\brevis(ar|ion|en)\b/,
    /\bnos (mando|mandaron|envio|enviaron|paso|pasaron)\b/,
  ],
};

const TIPOS: readonly TipoConocido[] = ['nda', 'proveedor', 'revision_documento'];

export function clasificar(texto: string): TipoPedido {
  const normalizado = normalizarTexto(texto);
  let mejor: TipoPedido = 'desconocido';
  let maximo = 0;
  let empate = false;
  for (const tipo of TIPOS) {
    const puntaje = (SEÑALES[tipo] ?? []).filter((señal) => señal.test(normalizado)).length;
    if (puntaje > maximo) {
      maximo = puntaje;
      mejor = tipo;
      empate = false;
    } else if (puntaje === maximo && puntaje > 0) {
      empate = true;
    }
  }
  return maximo === 0 || empate ? 'desconocido' : mejor;
}
