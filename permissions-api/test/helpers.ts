import { request as httpRequest } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SIGNATURE_HEADER, signWithBody, signRequest } from '../../contract/src/index.ts';
import type { RequestStatus, RequestSummary } from '../../contract/src/index.ts';
import type { Dependencies } from '../src/query.ts';
import { listen } from '../src/http.ts';
import { AccessLog } from '../src/log.ts';

export const TEST_SECRET = 'secret-e2e-4b9d';
export const FIXED_CLOCK = '2026-12-06T12:00:00.000Z';
export const fixedLog = (): AccessLog => new AccessLog(() => FIXED_CLOCK);

export function fictitiousDeps(extra: Partial<Dependencies> = {}): { deps: Dependencies; log: AccessLog; notices: string[] } {
  const notices: string[] = [];
  const log = fixedLog();
  const deps: Dependencies = { log, notify: (line) => { notices.push(line); }, ...extra };
  return { deps, log, notices };
}

export const TRAPS = {
  content: 'content-trap-7f3a',
  attachment: 'attachment-trap-7f3a',
  body: 'body-trap-7f3a',
  user: 'user-trap-xyz',
  error: 'error-trap-7f3a',
} as const;

export async function launch(deps: Dependencies): Promise<{ port: number; server: Server; close(): Promise<void> }> {
  const server = await listen(deps, 0);
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    server,
    close: () => new Promise<void>((resolve) => {
      server.close(() => { resolve(); });
      server.closeAllConnections();
    }),
  };
}

export interface Request { method?: string; path: string; headers?: Record<string, string | string[]>; body?: Uint8Array }
export interface Received { status: number; body: string; raw: [string, string][] }

// node:http and not fetch: fetch normalizes paths like //requests or ..
export function request(port: number, { method = 'GET', path, headers, body }: Request): Promise<Received> {
  return new Promise((resolve, reject) => {
    // With a body and no explicit framing, set content-length: node:http does not frame a GET, DELETE or OPTIONS on its own,
    // and the server would read the body as another request on the same connection (on macOS it drops the next case's connection).
    const names = Object.keys(headers ?? {}).map((n) => n.toLowerCase());
    const framed = body === undefined || names.includes('content-length') || names.includes('transfer-encoding')
      ? headers : { ...headers, 'content-length': String(body.byteLength) };
    const req = httpRequest({ host: '127.0.0.1', port: port, method: method, path: path, headers: framed }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (t: Buffer) => { chunks.push(t); });
      res.on('end', () => {
        const raw: [string, string][] = [];
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) raw.push([res.rawHeaders[i] ?? '', res.rawHeaders[i + 1] ?? '']);
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), raw });
      });
    });
    req.once('error', reject);
    req.end(body);
  });
}

export const noDate = (raw: [string, string][]): [string, string][] => raw.filter(([n]) => n.toLowerCase() !== 'date');

// One summary per status, as app sends them. Data owned by these tests: permissions imports nothing from app.
export const SUMMARIES: Readonly<Record<RequestStatus, RequestSummary>> = {
  received: { id: 'P-0001', status: 'received', requesters: ['laura.gomez@empresa.test'], assignee: null, missing: [] },
  incomplete: { id: 'P-0002', status: 'incomplete', requesters: ['martin.ruiz@empresa.test'], assignee: null, missing: ['counterparty'] },
  in_triage: { id: 'P-0003', status: 'in_triage', requesters: ['ana.torres@empresa.test'], assignee: null, missing: [] },
  in_template: {
    id: 'P-0004', status: 'in_template', requesters: ['laura.gomez@empresa.test', 'sofia.paz@empresa.test'], assignee: 'carla', missing: [],
  },
  in_drafting: { id: 'P-0005', status: 'in_drafting', requesters: ['diego.alvarez@empresa.test'], assignee: 'julia', missing: [] },
  in_specialized_review: {
    id: 'P-0006', status: 'in_specialized_review', requesters: ['sofia.paz@empresa.test'], assignee: null, missing: [],   // escalated by carla, queued
  },
  ready_for_delivery: { id: 'P-0007', status: 'ready_for_delivery', requesters: ['martin.ruiz@empresa.test'], assignee: 'tomas', missing: [] },
  completed: { id: 'P-0008', status: 'completed', requesters: ['ana.torres@empresa.test'], assignee: 'pablo', missing: [] },
};

// A signed query, as app makes it.
export async function ask(port: number, path: string, body: unknown): Promise<Received> {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const signature = await signWithBody(TEST_SECRET, 'POST', path, bytes);
  return request(port, { method: 'POST', path, headers: { [SIGNATURE_HEADER]: signature, 'content-type': 'application/json' }, body: bytes });
}

export async function readSigned(port: number, path: string): Promise<Received> {
  return request(port, { path, headers: { [SIGNATURE_HEADER]: await signRequest(TEST_SECRET, 'GET', path) } });
}
