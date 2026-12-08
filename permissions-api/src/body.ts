import type { IncomingMessage } from 'node:http';

// Reads the whole body. Past the cap it keeps reading without storing (cutting it off reaches the client as ECONNRESET)
// and returns undefined. A stream error also gives undefined. Never rejects.
export async function readBody(req: IncomingMessage, cap: number): Promise<Uint8Array | undefined> {
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const t of req) {
      const b = t as Buffer;
      total += b.length;
      if (total <= cap) chunks.push(b);
    }
  } catch {
    return undefined;
  }
  return total > cap ? undefined : new Uint8Array(Buffer.concat(chunks));
}
