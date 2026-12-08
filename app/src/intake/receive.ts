import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { InvalidCredentials, readCredentials } from './sources/credentials.ts';
import type { Credentials } from './sources/credentials.ts';
import { createGmailClient, GmailError } from './sources/gmail-http.ts';
import { ImportWithCursor, sync } from './sources/gmail.ts';
import type { GmailClient, BatchReport } from './sources/gmail.ts';
import { buildReport } from './report.ts';
import { overview } from './overview.ts';
import { unexpectedError } from './errors.ts';
import { openStore, BaseIncompatible, resolveBasePath, InvalidBasePath } from './store.ts';
import type { EntryResult, Store } from './store.ts';
import type { Report } from './types.ts';

export const USAGE = 'Usage: npm run receive -- [--once] [--interval <seconds>] [--base <path>] [--credentials <path>] [--import <n>]';
export const CUT = 'Corte: se guardó hasta la última tanda completa';
export interface ReceiveArguments { once: boolean; interval: number; base?: string; credentials?: string; import?: number }
export interface ReceiveDependencies {
  env: NodeJS.ProcessEnv;
  output: (text: string) => void;
  error: (text: string) => void;
  createClient: (cred: Credentials, signal: AbortSignal) => GmailClient;
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
  signal: AbortSignal;
  openStore: (path: string) => Store;
}

const integer = (v: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
};

export function readArguments(argv: string[]): ReceiveArguments | null {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv, strict: true, allowPositionals: false,
      options: {
        'once': { type: 'boolean' }, interval: { type: 'string' }, base: { type: 'string' },
        credentials: { type: 'string' }, import: { type: 'string' },
      },
    }));
  } catch {
    return null;
  }
  const { interval, base, credentials, import: importCount } = values;
  if ([interval, base, credentials, importCount].includes('')) return null;
  const once = values['once'] === true;
  if (once && interval !== undefined) return null;
  const seconds = interval === undefined ? 60 : integer(interval, 10, 3600);
  if (seconds === null) return null;
  const n = importCount === undefined ? undefined : integer(importCount, 1, 500);
  if (n === null) return null;
  return {
    once, interval: seconds,
    ...(base === undefined ? {} : { base }),
    ...(credentials === undefined ? {} : { credentials }),
    ...(n === undefined ? {} : { import: n }),
  };
}

// Solo modo, historyIds y cantidades (05 §5): nunca contenido.
export function reportLine(inf: BatchReport): string {
  const n = (c: EntryResult['kind']) => inf.entries.filter((e) => e.kind === c).length;
  return `gmail ${inf.mode}: historyId ${inf.since ?? '-'} -> ${inf.until}; ${inf.entries.length} leídos (${n('processed')} procesados, ${n('already_processed')} ya procesados, ${n('error')} errores), ${inf.omitted} omitidos`
    + (inf.hasMore ? '; tope alcanzado: puede haber más mensajes sin leer' : '');
}

// Resumen del estado acumulado de la base (D12).
function reportOf(store: Store): Report {
  const result = store.readResult();
  return buildReport({
    readMessages: result.requests.reduce((n, p) => n + p.messages.length, 0),
    readErrors: store.readReadErrors(),
    result,
    expected: null,
  });
}

// Los errores propios tienen mensajes cerrados; de uno desconocido solo se muestran name y code.
function errorMessage(e: unknown): string {
  if (e instanceof InvalidBasePath || e instanceof BaseIncompatible || e instanceof InvalidCredentials
    || e instanceof GmailError || e instanceof ImportWithCursor) return e.message;
  return unexpectedError(e);
}

function byDefault(): ReceiveDependencies {
  return {
    env: process.env,
    output: (t) => console.log(t),
    error: (t) => console.error(t),
    createClient: (cred, signal) => createGmailClient(cred, { signal }),
    wait: (ms, signal) => setTimeout(ms, undefined, { signal: signal }),
    signal: new AbortController().signal,
    openStore,
  };
}

export async function receive(argv: string[], deps: Partial<ReceiveDependencies> = {}): Promise<number> {
  const d = { ...byDefault(), ...deps };
  const args = readArguments(argv);
  if (args === null) {
    d.error(USAGE);
    return 1;
  }
  let store: Store | undefined;
  const cut = () => {
    d.output(CUT);
    return 0;
  };
  try {
    const path = resolveBasePath(args.base, d.env);            // no crea nada
    const cred = readCredentials(args.credentials, d.env);    // antes de crear la base (CA-G22)
    store = d.openStore(path);                                 // una vez por proceso
    const client = d.createClient(cred, d.signal);              // una vez por proceso
    let importCount = args.import;
    for (;;) {
      if (d.signal.aborted) return cut();
      try {
        const inf = await sync(client, store, importCount === undefined ? {} : { import: importCount });
        importCount = undefined;                                    // solo la primera vuelta exitosa importa (CA-G13)
        if (args.once || inf.mode !== 'incremental' || inf.entries.length > 0) {
          d.output(reportLine(inf));
          d.output(overview(reportOf(store)));
        }
      } catch (e) {
        if (d.signal.aborted) return cut();
        if (!(e instanceof GmailError && e.transient) || args.once) throw e;
        d.error(`${e.message}; se reintenta en ${args.interval} s`);
      }
      if (args.once) return 0;
      try {
        await d.wait(args.interval * 1000, d.signal);
      } catch (e) {
        if (d.signal.aborted) return cut();
        throw e;
      }
    }
  } catch (e) {
    d.error(errorMessage(e));
    return 1;
  } finally {
    store?.close();
  }
}

if (import.meta.main) {
  const cut = new AbortController();
  process.once('SIGINT', () => cut.abort());
  process.once('SIGTERM', () => cut.abort());
  process.exitCode = await receive(process.argv.slice(2), { signal: cut.signal });
}
