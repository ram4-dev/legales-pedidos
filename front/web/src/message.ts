import { useSyncExternalStore } from 'react';

// `message-global` is the aria-live region: the reason for the error or what happened, as text.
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
