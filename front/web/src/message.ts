import { useSyncExternalStore } from 'react';

// «mensaje-global» es la región aria-live: motivo del error o de lo que pasó, en texto.
interface Message { readonly text: string; readonly isError: boolean }
let current: Message = { text: '', isError: false };
const listeners = new Set<() => void>();

export function showMessage(text: string, isError = false): void {
  current = { text, isError: isError && text !== '' };
  for (const o of listeners) o();
}

export function useMessage(): Message {
  return useSyncExternalStore((o) => { listeners.add(o); return () => { listeners.delete(o); }; }, () => current);
}
