import { GmailError } from '../../src/intake/sources/gmail-http.ts';
import { sync } from '../../src/intake/sources/gmail.ts';
import type { GmailClient, Destination } from '../../src/intake/sources/gmail.ts';
import { reportLine } from '../../src/intake/receive.ts';

export interface RoundOptions {
  client: GmailClient; destination: Destination; signal: AbortSignal; seconds: number;     // seconds: the N in "retrying in N s"
  output(text: string): void; error(text: string): void;
}

// Test copy of the receive "round": one sync + report. true = batch saved; false = transient failure reported, or abort.
export function createRound(o: RoundOptions): () => Promise<boolean> {
  return async () => {
    try {
      const inf = await sync(o.client, o.destination);
      if (inf.mode !== 'incremental' || inf.entries.length > 0) o.output(reportLine(inf));
      return true;
    } catch (e) {
      if (o.signal.aborted) return false;
      if (!(e instanceof GmailError && e.transient)) throw e;
      o.error(`${e.message}; retrying in ${o.seconds} s`);
      return false;
    }
  };
}
