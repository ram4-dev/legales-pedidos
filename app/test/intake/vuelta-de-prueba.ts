import { ErrorGmail } from '../../src/intake/fuentes/gmail-http.ts';
import { sincronizar } from '../../src/intake/fuentes/gmail.ts';
import type { ClienteGmail, Destino } from '../../src/intake/fuentes/gmail.ts';
import { lineaInforme } from '../../src/intake/recibir.ts';

export interface OpcionesVuelta {
  cliente: ClienteGmail; destino: Destino; señal: AbortSignal; segundos: number;     // segundos: el del texto «se reintenta en N s»
  salida(texto: string): void; error(texto: string): void;
}

// Copia de prueba de la «vuelta» de recibir: una sincronización + informe. true = tanda guardada; false = falla transitoria informada o corte.
export function crearVuelta(o: OpcionesVuelta): () => Promise<boolean> {
  return async () => {
    try {
      const inf = await sincronizar(o.cliente, o.destino);
      if (inf.modo !== 'incremental' || inf.entradas.length > 0) o.salida(lineaInforme(inf));
      return true;
    } catch (e) {
      if (o.señal.aborted) return false;
      if (!(e instanceof ErrorGmail && e.transitorio)) throw e;
      o.error(`${e.message}; se reintenta en ${o.segundos} s`);
      return false;
    }
  };
}
