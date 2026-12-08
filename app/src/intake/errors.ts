// For an unknown error, show only name and code: never the message, which may carry content or secrets.
export function unexpectedError(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  return `Unexpected error: ${e instanceof Error ? e.name : typeof e}` + (typeof code === 'string' ? ` (${code})` : '');
}
