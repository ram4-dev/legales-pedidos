import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO } from './test-paths.ts';
import { readInbox } from '../../src/intake/inbox.ts';
import { openStore } from '../../src/intake/store.ts';

const { messages, errors } = await readInbox(DEMO);

test('CA-C16: on the demo inbox there is one fact per event, in order, and the referred_to_triage facts match the referrals', async () => {
  const s = openStore(':memory:');
  s.processNew({ messages, errors });
  const { events, referrals } = s.readResult();
  const r = await s.readSince(null);
  s.close();
  assert.equal(r.kind, 'ok');
  if (r.kind !== 'ok') return;
  assert.ok(events.length > 0);
  assert.equal(r.events.length, events.length);
  r.events.forEach((h, i) => {
    assert.equal(h.id, `intake:${i + 1}`);
    assert.equal(h.action, events[i]?.action);
    assert.equal(h.requestId, events[i]?.requestId);
    assert.equal(h.at, events[i]?.at);
  });
  assert.equal(r.cursor, `intake:${events.length}`);
  const referred = r.events.flatMap((h) => (h.action === 'referred_to_triage' ? [{ requestId: h.requestId, type: h.type }] : []));
  assert.ok(referred.length > 0);
  assert.deepEqual(referred, referrals.map((d) => ({ requestId: d.requestId, type: d.type })));
});

test('CA-C13: on the demo inbox, reading in two batches gives the same as reading everything', async () => {
  const sorted = [...messages].sort((a, b) =>
    a.receivedAt !== b.receivedAt ? (a.receivedAt < b.receivedAt ? -1 : 1) : a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0);
  const half = Math.floor(sorted.length / 2);
  const s = openStore(':memory:');
  s.processNew({ messages: sorted.slice(0, half) });
  const first = await s.readSince(null);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  s.processNew({ messages: sorted.slice(half), errors });
  const second = await s.readSince(first.cursor);
  const all = await s.readSince(null);
  s.close();
  assert.equal(second.kind, 'ok');
  assert.equal(all.kind, 'ok');
  if (second.kind !== 'ok' || all.kind !== 'ok') return;
  assert.ok(first.events.length > 0 && second.events.length > 0);
  assert.deepEqual([...first.events, ...second.events], all.events);
  assert.equal(second.cursor, all.cursor);
});
