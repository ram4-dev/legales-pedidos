// Reloj de la demo: ISO estrictamente creciente aunque dos llamadas caigan en el mismo milisegundo.
export function createClock(nowMs: () => number = Date.now): () => string {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    last = Math.max(nowMs(), last + 1);
    return new Date(last).toISOString();
  };
}
