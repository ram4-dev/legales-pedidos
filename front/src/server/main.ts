import { readEnv } from './env.ts';
import { start } from './http.ts';

const e = readEnv(process.env);
if (e.kind === 'error') {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
} else {
  try {
    const server = await start({ port: e.port, app: e.app });
    process.stdout.write(`front listening on http://127.0.0.1:${server.port}\n`);
  } catch {
    process.stderr.write(`front: could not listen on port ${e.port}\n`);
    process.exitCode = 1;
  }
}
