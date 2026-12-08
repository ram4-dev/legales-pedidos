import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_KEYS } from '../../src/contract/index.ts';
import type { ManagerCommand } from '../../src/contract/index.ts';
import { createManager } from '../../src/manager/manager.ts';

const BASE = ['source', 'at', 'requestId', 'commandId', 'actor', 'from', 'to', 'action'];
const KEYS: Readonly<Record<string, readonly string[]>> = {
  entered: [...BASE, 'type'],
  track_assigned: [...BASE, 'track'],
  taken: BASE,
  escalated: BASE,
  data_requested: [...BASE, 'missing'],
  version_uploaded: BASE,
  ready: BASE,
  completed: BASE,
};

test('los hechos de ejecutar tienen exactamente las claves de su acción y ninguna de contenido', async () => {
  const g = createManager();
  const p = { commandId: 'r1', requestId: 'P-0042' } as const;
  const commands: readonly ManagerCommand[] = [
    { ...p, type: 'enter', requestType: 'nda' }, { ...p, type: 'assign_track', track: 'template' },
    { ...p, type: 'take', by: 'carla' }, { ...p, type: 'escalate', by: 'carla' },
    { ...p, type: 'request_data', by: 'carla', missing: ['term'] },
    { ...p, type: 'upload_version', by: 'carla', sha256: 'a'.repeat(64), bytes: 1 },
    { ...p, type: 'mark_ready', by: 'carla' }, { ...p, type: 'complete', by: 'carla' },
  ];
  const actions = new Set<string>();
  for (const c of commands) {
    const d = await g.run(c);
    assert.equal(d.kind, 'applied');
    if (d.kind !== 'applied') return;
    actions.add(d.event.action);
    assert.deepEqual(Object.keys(d.event).sort(), [...(KEYS[d.event.action] ?? [])].sort());
    for (const k of CONTENT_KEYS) assert.equal(k in d.event, false, k);
  }
  assert.deepEqual([...actions].sort(), Object.keys(KEYS).sort());
});

test('los hechos de leerDesde tienen exactamente las claves de su acción y ninguna de contenido', async () => {
  const r = await createManager().readSince(null);
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.ok(r.events.length > 0);
  for (const h of r.events) {
    assert.deepEqual(Object.keys(h).sort(), [...(KEYS[h.action] ?? []), 'id'].sort(), h.id);
    for (const k of CONTENT_KEYS) assert.equal(k in h, false, `${h.id} tiene ${k}`);
  }
});
