import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overview } from '../../src/intake/overview.ts';
import type { Report } from '../../src/intake/types.ts';

const metric = { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 };

const base: Report = {
  readMessages: 0, readErrors: [], requests: [], merges: [], possibleDuplicates: [],
  referrals: [], events: [],
  evaluation: {
    duplicates: metric,
    possibleDuplicates: { expected: 0, marked: 0, match: 0 },
    missingAtEntry: metric,
    requests: {
      expected: 2, obtained: 2,
      differences: [
        { source: 'm01@empresa.test', requestId: 'P-0001', problem: 'status: expected incomplete, got received' },
        { source: 'chat:c09', problem: 'missing request' },
      ],
    },
    readErrors: { expected: 0, obtained: 0, match: 0 },
  },
};

test('evaluation differences are listed with source, optional request and problem', () => {
  const lines = overview(base).split('\n');
  const i = lines.indexOf('  Requests: expected 2, got 2, differences 2');
  assert.notEqual(i, -1);
  assert.equal(lines[i + 1], '    - m01@empresa.test P-0001: status: expected incomplete, got received');
  assert.equal(lines[i + 2], '    - chat:c09: missing request');
});

test('without evaluation it says it is not evaluated', () => {
  const text = overview({ ...base, evaluation: null });
  assert.match(text, /^0 messages, 0 requests$/m);
  assert.match(text, /No expected\.json: not evaluated/);
});
