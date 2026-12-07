import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from '../contrato/index.ts';
import { unaALaVez } from '../lectura/index.ts';

export interface Espejo {
  actualizar(): Promise<void>;                 // lee lo nuevo de la API de permisos; se llama fuera de la cola
  readonly fuente: FuenteHechos<HechoPermisos>;   // lee solo lo ya copiado, sin HTTP
}

// Copia local de los hechos de permisos: Auditoría y Métricas los leen de acá dentro de la cola, sin esperar a otro servicio.
export function crearEspejo(remota: FuenteHechos<HechoPermisos>): Espejo {
  const hechos: HechoPermisos[] = [];
  let cursorRemoto: Cursor | null = null;
  return {
    // Las llamadas concurrentes comparten una lectura: un hecho no se copia dos veces.
    actualizar: unaALaVez(async () => {
      const l = await remota.leerDesde(cursorRemoto);
      if (l.clase !== 'ok') throw new Error('cursor_invalido');
      hechos.push(...l.hechos);
      cursorRemoto = l.cursor;
    }),
    fuente: {
      leerDesde: async (desde): Promise<LecturaHechos<HechoPermisos>> => {
        const n = desde === null ? 0 : hechos.findIndex((h) => h.id === desde) + 1;
        if (n === 0 && desde !== null) return { clase: 'cursor_invalido' };
        const nuevos = hechos.slice(n);
        return { clase: 'ok', hechos: nuevos, cursor: nuevos.at(-1)?.id ?? desde };
      },
    },
  };
}
