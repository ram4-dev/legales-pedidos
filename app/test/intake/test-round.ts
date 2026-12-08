import { GmailError } from '../../src/intake/sources/gmail-http.ts';
import { sync } from '../../src/intake/sources/gmail.ts';
import type { GmailClient, Destination } from '../../src/intake/sources/gmail.ts';
import { reportLine } from '../../src/intake/receive.ts';

export interface RoundOptions {
  client: GmailClient; destination: Destination; signal: AbortSignal; seconds: number;     // segundos: el del texto «se reintenta en N s»
  output(text: string): void; error(text: string): void;
}

// Copia de prueba de la «vuelta» de recibir: una sincronización + informe. true = tanda guardada; false = falla transitoria informada o corte.
export function createRound(o: RoundOptions): () => Promise<boolean> {
  return async () => {
    try {
      const inf = await sync(o.client, o.destination);
      if (inf.mode !== 'incremental' || inf.entries.length > 0) o.output(reportLine(inf));
      return true;
    } catch (e) {
      if (o.signal.aborted) return false;
      if (!(e instanceof GmailError && e.transient)) throw e;
      o.error(`${e.message}; se reintenta en ${o.seconds} s`);
      return false;
    }
  };
}
