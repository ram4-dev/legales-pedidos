import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { VISIBLE_FIELDS, ACCESS_PATH, VISIBLE_PATH } from '../../src/contract/index.ts';

export type PermissionsMode = 'empty' | 'extra_key' | 'foreign_id' | 'garbage' | 'error500';
export interface FakePermissions { readonly url: string; readonly received: readonly unknown[]; close(): Promise<void> }

const reply = (res: ServerResponse, status: number, text: string): void => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(text);
};

function requestedSummaries(c: unknown): string[] {
  const summaries = (c as { summaries?: unknown } | null)?.summaries;
  return Array.isArray(summaries) ? summaries.map((f) => String((f as { id?: unknown }).id)) : [];
}

// A fake permissions API, without signatures: stores the JSON of each body and replies according to the mode.
export async function launchFakePermissions(mode: PermissionsMode): Promise<FakePermissions> {
  const received: unknown[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (t: Buffer) => chunks.push(t));
    req.on('end', () => {
      let body: unknown;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = undefined; }
      received.push(body);
      if (mode === 'error500') { reply(res, 500, '{}'); return; }
      if (mode === 'garbage') { reply(res, 200, 'not json'); return; }
      if (req.url === VISIBLE_PATH) {
        const ids = requestedSummaries(body);
        // With a requester the reply is a requester's: if app accepted it, «my requests» would not be [].
        const role = (body as { user?: unknown } | null)?.user === 'laura' ? 'requester' : 'legal_assignee';
        const decision = (id: string): Record<string, unknown> => ({ id, role, fields: [...VISIBLE_FIELDS] });
        const visible = mode === 'empty' ? []
          : mode === 'extra_key' ? ids.map((id) => ({ ...decision(id), status: 'x' }))
            : [...ids.map(decision), decision('P-9999')];
        reply(res, 200, JSON.stringify({ kind: 'ok', visible }));
        return;
      }
      if (req.url === ACCESS_PATH) {
        reply(res, 200, mode === 'empty' ? '{"kind":"denied"}' : mode === 'extra_key' ? '{"kind":"allowed","extra":1}' : '{"kind":"si"}');
        return;
      }
      reply(res, 404, '{}');
    });
  });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    received,
    close: () => new Promise<void>((r) => { server.close(() => { r(); }); server.closeAllConnections(); }),
  };
}
