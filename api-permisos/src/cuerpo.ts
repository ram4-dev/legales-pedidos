import type { IncomingMessage } from 'node:http';

// Lee el cuerpo entero. Pasado el tope sigue leyendo sin guardar (cortar a mitad le llega al cliente como ECONNRESET)
// y devuelve undefined. Un error del stream también da undefined. Nunca rechaza.
export async function leerCuerpo(req: IncomingMessage, tope: number): Promise<Uint8Array | undefined> {
  const trozos: Buffer[] = [];
  let total = 0;
  try {
    for await (const t of req) {
      const b = t as Buffer;
      total += b.length;
      if (total <= tope) trozos.push(b);
    }
  } catch {
    return undefined;
  }
  return total > tope ? undefined : new Uint8Array(Buffer.concat(trozos));
}
