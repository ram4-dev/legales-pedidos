// De un error desconocido solo se muestran name y code: nunca el mensaje, que puede traer contenido o secretos.
export function errorInesperado(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  return `Error inesperado: ${e instanceof Error ? e.name : typeof e}` + (typeof code === 'string' ? ` (${code})` : '');
}
