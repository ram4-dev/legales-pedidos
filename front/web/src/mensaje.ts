import { useSyncExternalStore } from 'react';

// «mensaje-global» es la región aria-live: motivo del error o de lo que pasó, en texto.
interface Mensaje { readonly texto: string; readonly esError: boolean }
let actual: Mensaje = { texto: '', esError: false };
const oyentes = new Set<() => void>();

export function mostrarMensaje(texto: string, esError = false): void {
  actual = { texto, esError: esError && texto !== '' };
  for (const o of oyentes) o();
}

export function useMensaje(): Mensaje {
  return useSyncExternalStore((o) => { oyentes.add(o); return () => { oyentes.delete(o); }; }, () => actual);
}
