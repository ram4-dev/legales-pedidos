import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `missing row «${key}»`);
  return f;
};

test('CA-T31: the root README marks Triage as a stateless mock and the Manager as in memory', () => {
  const md = read('../../../README.md');
  const i = md.indexOf('## Repo structure');
  assert.ok(i >= 0, 'missing section «Repo structure»');
  const rest = md.slice(i + 1);
  const j = rest.indexOf('\n## ');
  const structure = j < 0 ? rest : rest.slice(0, j);
  assert.ok(structure.includes('src/triage/'));
  assert.ok(structure.includes('src/manager/'));
  assert.ok(!structure.includes('(#21, pending)'));
  assert.ok(row(md, 'Triage').includes('Stateless mock in'), '«Triage» does not say «Stateless mock in»');
  assert.ok(row(md, 'Request Manager').includes('In memory in'), '«Request Manager» does not say «In memory in»');
});

test('CA-T31: app/README.md explains Triage and the Manager', () => {
  const md = read('../../README.md');
  for (const s of [
    '## Triage', '## Manager', 'CRITERIA_BY_TYPE', 'validate with Legal', 'createManager',
    'stateless mocks', 'fixed fictitious data', 'run', 'summary', 'queue', 'readSince', 'createMockRepository',
    'createManagerInMemory', 'createRepositoryInMemory',
  ]) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
  assert.ok(!md.includes('is still pending'));
});
