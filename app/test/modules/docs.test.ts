import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `missing row «${key}»`);
  return f;
};

test('CA-N24: the root README places src/reader and the #23 modules and no longer marks them pending', () => {
  const md = read('../../../README.md');
  const start = md.indexOf('## Repo structure');
  assert.ok(start >= 0, 'missing section «Repo structure»');
  const rest = md.slice(start + 3);
  const end = rest.indexOf('\n## ');
  const section = end >= 0 ? rest.slice(0, end) : rest;
  for (const s of ['src/reader/', 'src/notifications/', 'src/audit/', 'src/metrics/']) {
    assert.ok(section.includes(s), `missing «${s}»`);
  }
  assert.ok(!section.includes('(#23, pending)'), 'the #23 modules are still marked pending');
  const f = row(md, 'Notifications, audit, metrics');
  assert.ok(!f.includes('Pending'), 'the row still says «Pending»');
});

test('CA-N24: app/README.md explains the reader, the three modules, sync and that they send nothing', () => {
  const md = read('../../README.md');
  for (const s of [
    'src/reader/', 'createNotifications', 'createAudit', 'createMetrics', 'sync', 'in memory', 'send nothing',
  ]) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
});

test('CA-N24: docs/decisions.md marks the two controls as done in the app (in memory)', () => {
  const md = read('../../../docs/decisions.md');
  for (const key of ['Append-only audit', 'Logs and notifications without content']) {
    assert.ok(row(md, key).trimEnd().endsWith('| Done in the app (in memory) |'), `«${key}» is not done`);
  }
});
