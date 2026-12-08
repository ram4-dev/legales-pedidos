import type { Cursor, EventSource, PermissionsEvent, EventRead } from '../contract/index.ts';
import { oneAtATime } from '../reader/index.ts';

export interface Mirror {
  update(): Promise<void>;                 // lee lo nuevo de la API de permisos; se llama fuera de la cola
  readonly source: EventSource<PermissionsEvent>;   // lee solo lo ya copiado, sin HTTP
}

// Copia local de los hechos de permisos: Auditoría y Métricas los leen de acá dentro de la cola, sin esperar a otro servicio.
export function createMirror(remote: EventSource<PermissionsEvent>): Mirror {
  const events: PermissionsEvent[] = [];
  let remoteCursor: Cursor | null = null;
  return {
    // Las llamadas concurrentes comparten una lectura: un hecho no se copia dos veces.
    update: oneAtATime(async () => {
      const l = await remote.readSince(remoteCursor);
      if (l.kind !== 'ok') throw new Error('invalid_cursor');
      events.push(...l.events);
      remoteCursor = l.cursor;
    }),
    source: {
      readSince: async (since): Promise<EventRead<PermissionsEvent>> => {
        const n = since === null ? 0 : events.findIndex((h) => h.id === since) + 1;
        if (n === 0 && since !== null) return { kind: 'invalid_cursor' };
        const fresh = events.slice(n);
        return { kind: 'ok', events: fresh, cursor: fresh.at(-1)?.id ?? since };
      },
    },
  };
}
