import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { serveStatic } from './static.ts';
import { resend } from './proxy.ts';

export interface ServerOptions {
  readonly port: number;
  readonly app: string;          // origin of the app service (/api/* and /requests/*)
  readonly proxyTimeMs?: number;
  readonly notify?: (line: string) => void;
}
export interface RunningServer { readonly port: number; close(): Promise<void> }

export const UNEXPECTED_NOTICE = 'front: unexpected error';

function json(res: ServerResponse, status: number, body: Buffer): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(body.length), 'cache-control': 'no-store' });
  res.end(body);
}
const BODY_404 = Buffer.from(JSON.stringify({ error: 'not found' }));
const BODY_500 = Buffer.from(JSON.stringify({ error: 'internal error' }));

// The front knows no routes: /api/* and /requests/* go to app, and it serves the built interface. The permissions API is internal.
async function reply(req: IncomingMessage, res: ServerResponse, o: ServerOptions, notify: (line: string) => void): Promise<void> {
  try {
    const path = (req.url ?? '').split('?', 1)[0] ?? '';
    if (path.startsWith('/api/') || path.startsWith('/requests/')) { resend(req, res, { service: 'app', source: o.app }, notify, o.proxyTimeMs); return; }
    if (req.method === 'GET' && (await serveStatic(path, res))) return;
    json(res, 404, BODY_404);
  } catch {
    notify(UNEXPECTED_NOTICE);
    if (!res.headersSent) json(res, 500, BODY_500);
  }
}

const notifyByDefault = (line: string): void => { process.stderr.write(`${line}\n`); };

export function start(o: ServerOptions): Promise<RunningServer> {
  const notify = o.notify ?? notifyByDefault;
  const server = createServer((req, res) => { void reply(req, res, o, notify); });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve({
        port: (server.address() as AddressInfo).port,
        close: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
      });
    });
  });
}
