import type { Usuario } from '../contrato/index.ts';
import { unaALaVez } from '../lectura/index.ts';

// La copia de app del registro de personas y roles. El registro lo maneja la API de permisos: app lo vuelve a leer
// antes de atender cada pedido (fuera de la cola) y, mientras tanto, busca en lo último que leyó.
export interface Directorio {
  actualizar(): Promise<void>;          // nunca rechaza: si permisos no contesta, queda la copia anterior
  lista(): readonly Usuario[];
  persona(id: string): Usuario | undefined;
}

export function directorioFijo(personas: readonly Usuario[]): Directorio {
  return { actualizar: async () => undefined, lista: () => personas, persona: (id) => personas.find((p) => p.id === id) };
}

// leer: la ruta firmada RUTA_PERSONAS (main.ts usa leerPersonas). Sin una lectura buena, la lista está vacía y app niega todo.
export function directorioRemoto(leer: () => Promise<readonly Usuario[]>): Directorio {
  let personas: readonly Usuario[] = [];
  return {
    actualizar: unaALaVez(async () => {
      try { personas = await leer(); } catch { /* queda la copia anterior */ }
    }),
    lista: () => personas,
    persona: (id) => personas.find((p) => p.id === id),
  };
}
