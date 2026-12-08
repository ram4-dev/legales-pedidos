import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO } from './test-paths.ts';
import { similarOf } from './helpers.ts';
import type { RequestView } from './helpers.ts';
import { readInbox } from '../../src/intake/inbox.ts';
import { advance } from '../../src/intake/intake.ts';
import { openBaseInMemory, RepoSqlite } from '../../src/intake/base.ts';
import { candidateOf } from '../../src/intake/similarity.ts';


test('similar via SQL gives the same Jaccard and attachment as comparing against each request, and drops only those that share nothing', async () => {
  const { messages } = await readInbox(DEMO);
  const db = openBaseInMemory();
  const repo = new RepoSqlite(db);
  advance(repo, messages);
  const ids = db.prepare('SELECT id FROM requests ORDER BY position').all().map((f) => String(f['id']));
  const views: RequestView[] = ids.map((id) => {
    const p = repo.request(id)!;
    return { id, type: p.type, requesters: p.requesters, messages: repo.messagesOf(id), hashes: new Set(p.attachments.map((a) => a.sha256)) };
  });
  for (const m of messages) {
    const c = candidateOf(m);
    const expected = views.map((v) => similarOf(c, v)).filter((x) => x.jaccard > 0 || x.attachment);
    assert.deepEqual(repo.similar(c.words, c.hashes), expected, m.sourceId);
  }
  db.close();
});

test('processing a new message does not read the whole messages table', () => {
  const db = openBaseInMemory();
  const repo = new RepoSqlite(db);
  const plans: string[] = [];
  for (const sql of [
    'SELECT 1 FROM messages WHERE source_id = ?',
    "SELECT p.id FROM messages m JOIN requests p ON p.id = m.request_id WHERE m.source_id IN (SELECT value FROM json_each('[]')) ORDER BY p.position LIMIT 1",
    'SELECT json FROM messages WHERE request_id = ? ORDER BY position',
    "SELECT m.request_id FROM (SELECT message, count(*) AS common FROM message_words WHERE word IN (SELECT value FROM json_each('[]')) GROUP BY message) c JOIN messages m ON m.position = c.message JOIN requests p ON p.id = m.request_id",
  ]) {
    for (const f of db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all()) plans.push(String(f['detail']));
  }
  assert.ok(repo.nextId() === 'P-0001');
  assert.ok(!plans.some((d) => /^SCAN m\b|^SCAN messages\b/.test(d)), plans.join('\n'));
  db.close();
});
