import test from 'node:test';
import assert from 'node:assert/strict';
import { cursor, cursorNumber } from '../../src/contract/index.ts';
import type { EventSource, PermissionsEvent } from '../../src/contract/index.ts';
import { createMirror } from '../../src/server/permissions-mirror.ts';

const event = (n: number): PermissionsEvent => ({
  id: cursor('permissions', n), source: 'permissions', at: `2026-12-06T12:00:0${n}.000Z`, requestId: 'P-0001', user: 'laura', action: 'access_allowed',
});

// Like the permissions API: append-only, and a cursor past the last one is invalid. Each read takes a little while.
function remote(): { events: PermissionsEvent[]; source: EventSource<PermissionsEvent> } {
  const events: PermissionsEvent[] = [];
  return {
    events,
    source: {
      readSince: async (since) => {
        await new Promise((r) => setTimeout(r, 10));
        const n = since === null ? 0 : cursorNumber('permissions', since);
        if (n === undefined || n > events.length) return { kind: 'invalid_cursor' };
        const fresh = events.slice(n);
        return { kind: 'ok', events: fresh, cursor: fresh.at(-1)?.id ?? since };
      },
    },
  };
}

test('#33: the mirror copies each event once, even when updated several times at once', async () => {
  const r = remote();
  r.events.push(event(1), event(2));
  const e = createMirror(r.source);
  assert.deepEqual(await e.source.readSince(null), { kind: 'ok', events: [], cursor: null });
  await Promise.all([e.update(), e.update(), e.update()]);
  r.events.push(event(3));
  await Promise.all([e.update(), e.update()]);
  assert.deepEqual(await e.source.readSince(null), { kind: 'ok', events: [event(1), event(2), event(3)], cursor: 'permissions:3' });
});

test('#33: the mirror reads like the permissions API: from the start, after a known event, or invalid_cursor', async () => {
  const r = remote();
  r.events.push(event(1), event(2));
  const e = createMirror(r.source);
  await e.update();
  assert.deepEqual(await e.source.readSince('permissions:1'), { kind: 'ok', events: [event(2)], cursor: 'permissions:2' });
  assert.deepEqual(await e.source.readSince('permissions:2'), { kind: 'ok', events: [], cursor: 'permissions:2' });
  for (const unknown of ['permissions:3', 'intake:1', 'other']) {
    assert.deepEqual(await e.source.readSince(unknown), { kind: 'invalid_cursor' }, unknown);
  }
});

test('#33: if the permissions API replies invalid_cursor (for example, it restarted), update rejects', async () => {
  const r = remote();
  r.events.push(event(1), event(2));
  const e = createMirror(r.source);
  await e.update();
  r.events.length = 0;
  await assert.rejects(e.update());
  assert.deepEqual(await e.source.readSince(null), { kind: 'ok', events: [event(1), event(2)], cursor: 'permissions:2' });
});
