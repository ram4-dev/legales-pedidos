// Demo clock: strictly increasing ISO, even if two calls land in the same millisecond.
export function createClock(nowMs: () => number = Date.now): () => string {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    last = Math.max(nowMs(), last + 1);
    return new Date(last).toISOString();
  };
}
