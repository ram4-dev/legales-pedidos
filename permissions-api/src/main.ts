import type { AddressInfo } from 'node:net';
import { readEnv } from './env.ts';
import { listen } from './http.ts';
import { AccessLog } from './log.ts';

const e = readEnv(process.env);
if (e.kind === 'error') {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
} else {
  const log = new AccessLog();
  try {
    const server = await listen({ log, internal: { secret: e.secret, events: log } }, e.port);
    process.stdout.write(`permissions-api listening on http://127.0.0.1:${(server.address() as AddressInfo).port}\n`);
  } catch {
    process.stderr.write(`permissions-api: could not listen on port ${e.port}\n`);
    process.exitCode = 1;
  }
}
