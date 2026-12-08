import type { User } from '../contract/index.ts';
import { oneAtATime } from '../reader/index.ts';

// La copia de app del registro de personas y roles. El registro lo maneja la API de permisos: app lo vuelve a leer
// antes de atender cada pedido (fuera de la cola) y, mientras tanto, busca en lo último que leyó.
export interface Directory {
  update(): Promise<void>;          // nunca rechaza: si permisos no contesta, queda la copia anterior
  list(): readonly User[];
  person(id: string): User | undefined;
}

export function fixedDirectory(people: readonly User[]): Directory {
  return { update: async () => undefined, list: () => people, person: (id) => people.find((p) => p.id === id) };
}

// leer: la ruta firmada RUTA_PERSONAS (main.ts usa leerPersonas). Sin una lectura buena, la lista está vacía y app niega todo.
export function remoteDirectory(read: () => Promise<readonly User[]>): Directory {
  let people: readonly User[] = [];
  return {
    update: oneAtATime(async () => {
      try { people = await read(); } catch { /* queda la copia anterior */ }
    }),
    list: () => people,
    person: (id) => people.find((p) => p.id === id),
  };
}
