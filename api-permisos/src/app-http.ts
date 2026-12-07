import { llamarInterno, respuestaDetalle, respuestaFicha, rutaDetalle, rutaFicha } from '../../app/src/contrato/index.ts';
import type { DestinoInterno, FallaInterna, LecturaContenido, LecturaEstado } from '../../app/src/contrato/index.ts';
import { avisarPorDefecto } from './consulta.ts';

// Textos fijos: nunca llevan el ID, la URL, el status ni el secreto.
export const AVISOS_APP: Readonly<Record<FallaInterna, string>> = {
  sin_respuesta: 'api-permisos: app no responde',
  tiempo_agotado: 'api-permisos: app tardó de más',
  rechazado: 'api-permisos: app rechazó la consulta',
  fuera_de_contrato: 'api-permisos: respuesta de app fuera de contrato',
};

export function lecturasHttp(
  d: DestinoInterno & { readonly avisar?: (linea: string) => void },
): { readonly lectura: LecturaEstado; readonly contenido: LecturaContenido } {
  const avisar = d.avisar ?? avisarPorDefecto;
  const destino: DestinoInterno = d.tiempoMs === undefined ? { url: d.url, secreto: d.secreto } : { url: d.url, secreto: d.secreto, tiempoMs: d.tiempoMs };
  const fallar = (f: FallaInterna): never => {
    avisar(AVISOS_APP[f]);
    throw new Error(f);
  };
  return {
    lectura: {
      ficha: async (id) => {
        const l = await llamarInterno(destino, rutaFicha(id));
        if (l.clase === 'falla') return fallar(l.falla);
        const r = respuestaFicha(l.cuerpo, id);
        if (r === undefined) return fallar('fuera_de_contrato');
        return r.clase === 'no_existe' ? undefined : r.ficha;
      },
    },
    contenido: {
      detalle: async (id) => {
        const l = await llamarInterno(destino, rutaDetalle(id));
        if (l.clase === 'falla') return fallar(l.falla);
        const r = respuestaDetalle(l.cuerpo, id);
        if (r === undefined) return fallar('fuera_de_contrato');
        return r.clase === 'no_existe' ? undefined : r.detalle;
      },
    },
  };
}
