import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readInbox } from '../../src/intake/inbox.ts';
import { evaluate } from '../../src/intake/evaluate.ts';
import { processInbox } from '../../src/intake/intake.ts';
import { buildReport } from '../../src/intake/report.ts';
import { overview } from '../../src/intake/overview.ts';
import type { IntakeResult } from '../../src/intake/types.ts';
import { APP, DEMO } from './test-paths.ts';

const KEYS = [
  'readMessages', 'readErrors', 'requests', 'merges', 'possibleDuplicates',
  'referrals', 'events', 'evaluation',
];

test('CA-S17: buildReport returns the keys in order, and evaluation only when there is an expected file', async () => {
  const empty: IntakeResult = {
    requests: [], merges: [], possibleDuplicates: [], referrals: [], events: [],
  };
  const small = buildReport({ readMessages: 0, readErrors: [], result: empty, expected: null });
  assert.deepEqual(Object.keys(small), KEYS);
  assert.equal(small.evaluation, null);

  const { messages, errors, expected } = await readInbox(DEMO);
  assert.notEqual(expected, null);
  const result = processInbox(messages);
  const r = buildReport({ readMessages: messages.length, readErrors: errors, result, expected });
  assert.deepEqual(Object.keys(r), KEYS);
  assert.deepEqual(r.evaluation, evaluate(result, errors, expected!));
});

test('CA-S17: overview(buildReport(demo)) equals the stdout of npm run demo-intake', async () => {
  const { messages, errors, expected } = await readInbox(DEMO);
  const result = processInbox(messages);
  const r = buildReport({ readMessages: messages.length, readErrors: errors, result, expected });
  const p = spawnSync(process.execPath, ['src/intake/cli.ts', 'src/intake/fixtures/demo-inbox'], { cwd: APP, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stdout, overview(r) + '\n');
});
