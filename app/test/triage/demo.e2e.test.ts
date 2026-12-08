import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Track } from '../../src/contract/index.ts';
import { triageCommands } from '../../src/triage/triage.ts';
import { openStore } from '../../src/intake/store.ts';
import { readInbox } from '../../src/intake/inbox.ts';

const DEMO = fileURLToPath(new URL('../../src/intake/fixtures/demo-inbox', import.meta.url));
const store = openStore(':memory:');
after(() => store.close());

test('la bandeja de demo deja los 9 derivados en su ruta y P-0009 y P-0011 sin comandos', async () => {
  const { messages, errors } = await readInbox(DEMO);
  store.processNew({ messages, errors });
  const r = await store.readSince(null);
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  const paths = new Map<string, Track>();
  const commandsOf = new Map<string, number>();
  for (const h of r.events) {
    const cs = triageCommands(h);
    commandsOf.set(h.requestId, (commandsOf.get(h.requestId) ?? 0) + cs.length);
    for (const c of cs) if (c.type === 'assign_track') paths.set(c.requestId, c.track);
  }
  const byTrack = (track: Track): string[] => [...paths].filter(([, x]) => x === track).map(([id]) => id).sort();
  assert.deepEqual(byTrack('template'), ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008']);
  assert.deepEqual(byTrack('drafting'), ['P-0002', 'P-0004']);
  assert.deepEqual(byTrack('specialized_review'), ['P-0003', 'P-0010']);
  assert.equal(paths.size, 9);
  for (const id of ['P-0009', 'P-0011']) assert.equal(paths.has(id), false, id);
  for (const id of ['P-0009', 'P-0011']) assert.equal(commandsOf.get(id), 0, id);   // tienen hechos, pero ningún comando
});
