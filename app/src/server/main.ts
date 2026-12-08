import { httpDecider, httpEventSource, readPeople } from '../contract/index.ts';
import { remoteDirectory } from './directory.ts';
import { readEnv } from './env.ts';
import { start } from './http.ts';

const notify = (line: string): void => { process.stderr.write(`${line}\n`); };
const e = readEnv(process.env);
if (e.kind === 'error') {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
} else {
  try {
    const people = remoteDirectory(() => readPeople(e.permissions));
    const server = await start({ port: e.port, permissions: httpEventSource(e.permissions), decider: httpDecider(e.permissions, notify), people, notify });
    process.stdout.write(`app listening on http://127.0.0.1:${server.port}\n`);
  } catch {
    process.stderr.write(`app: could not listen on port ${e.port}\n`);
    process.exitCode = 1;
  }
}
