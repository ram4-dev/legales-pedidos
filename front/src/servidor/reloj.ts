// Reloj de la demo: ISO estrictamente creciente aunque dos llamadas caigan en el mismo milisegundo.
export function crearReloj(ahoraMs: () => number = Date.now): () => string {
  let ultimo = Number.NEGATIVE_INFINITY;
  return () => {
    ultimo = Math.max(ahoraMs(), ultimo + 1);
    return new Date(ultimo).toISOString();
  };
}
