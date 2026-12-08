import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMetrics, PENDING } from '../../src/metrics/index.ts';
import { fictitiousSources } from '../helpers/source.ts';

const readme = readFileSync(new URL('../../../metrics/README.md', import.meta.url), 'utf8');

// The README's `## ` sections: heading → text.
function sections(text: string): Map<string, string> {
  const output = new Map<string, string>();
  for (const chunk of text.split(/^## /m).slice(1)) {
    const cut = chunk.indexOf('\n');
    output.set(chunk.slice(0, cut).trim(), chunk.slice(cut + 1));
  }
  return output;
}

// The 13 lines of «Capacity» and «Quality» from the original README, and which computed or pending indicator each one maps to.
const ORIGINAL: readonly (readonly [string, readonly string[]])[] = [
  ['- Completed requests per person per week.', ['completedByPersonWeek']],
  ['- Cycle time per track (median and 90th percentile) and queue time.', ['cycleByTrack', 'queueByTrack']],
  ['- Percentage of requests resolved by template.', ['resolvedByTemplate']],
  ['- Percentage of requests incomplete on entry (goal: down).', ['incompleteAtEntry']],
  ['- Duplicates detected versus real duplicated work.', ['detectedDuplicates', 'real_duplicate_work']],
  ['- «Where is my request?» queries that still reach Legal (goal: down).', ['status_inquiries']],
  ['- Requests that arrive outside the `legales@` mailbox.', ['requests_outside_legal']],
  ['- Percentage of escalations from template to review.', ['escalations']],
  ['- Rework: versions sent back per request.', ['rework']],
  ['- Sampled review of requests resolved by template.', ['review_by_sampling']],
  ['- Deviations from approved templates without review.', ['template_deviations']],
  ['- Improper access incidents (goal: zero).', ['improper_access_incidents']],
  ['- Percentage of unauthorized accesses correctly denied (tests).', ['correctly_denied_accesses']],
];

test('CA-N22: metrics/README.md defines every indicator of Indicators in «How it is computed» and keeps the lists', () => {
  const s = sections(readme);
  const how = s.get('How it is computed');
  assert.ok(how !== undefined, 'missing section «How it is computed»');
  const keys = Object.keys(createMetrics(fictitiousSources()).compute());
  assert.equal(keys.length, 8);
  for (const key of keys) assert.ok(how.includes(`| \`${key}\` |`), `«How it is computed» does not define \`${key}\``);
  for (const word of ['Median', 'p90', 'null', 'Week']) assert.ok(how.includes(word), word);
  const capacity = s.get('Capacity (more requests with the same team)');
  const quality = s.get('Quality (do not lower the review)');
  assert.ok(capacity !== undefined && quality !== undefined, 'missing «Capacity» or «Quality»');
  const bullets = [...capacity.split('\n'), ...quality.split('\n')].filter((l) => l.startsWith('- '));
  assert.deepEqual(bullets, ORIGINAL.map(([line]) => line));
  assert.ok(readme.startsWith('# How we know it works\n'));
});

test('CA-N23: every PENDING entry has a reason and is in «Not computed yet», and every item of the original README is covered', () => {
  const s = sections(readme);
  const still = s.get('Not computed yet');
  assert.ok(still !== undefined, 'missing section «Not computed yet»');
  const names = [
    'status_inquiries', 'requests_outside_legal', 'real_duplicate_work', 'rework', 'review_by_sampling',
    'template_deviations', 'improper_access_incidents', 'correctly_denied_accesses', 'baseline',
  ];
  assert.deepEqual(PENDING.map((p) => p.indicator), names);
  for (const p of PENDING) {
    assert.ok(p.reason.trim().length > 0, `${p.indicator} has no reason`);
    assert.deepEqual(Object.keys(p).sort(), ['indicator', 'reason']);
    assert.ok(still.includes(`\`${p.indicator}\``), `«Not computed yet» does not list \`${p.indicator}\``);
  }
  assert.ok(Object.isFrozen(PENDING));
  // every line of the original README is covered by a computed indicator or a pending one
  const computed = Object.keys(createMetrics(fictitiousSources()).compute());
  assert.equal(ORIGINAL.length, 13);
  for (const [line, destinations] of ORIGINAL) {
    assert.ok(destinations.length > 0, line);
    for (const d of destinations) assert.ok(computed.includes(d) || names.includes(d), `${line} points to «${d}», which does not exist`);
  }
  const pending = s.get('Pending');
  assert.ok(pending !== undefined, 'missing section «Pending»');
  assert.doesNotMatch(pending, /Define how it is computed/);
  assert.match(pending, /baseline/);
});
