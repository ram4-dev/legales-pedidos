import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `missing row «${key}»`);
  return f;
};

test('CA-C2: the issue-workflow.md profile has app\'s preparar, verificar and probar la PR (with the Intake inside), and the paquetes row', () => {
  const md = read('../../../docs/issue-workflow.md');
  assert.ok(row(md, 'preparar').includes('`cd app && npm ci`'));
  assert.ok(
    row(md, 'verificar').includes(
      '`cd app && npm run typecheck && npm test`',
    ),
  );
  assert.ok(
    row(md, 'probar la PR').includes(
      '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
    ),
  );
  const packages = row(md, 'paquetes');
  for (const s of ['permissions-api/', 'front/', '"type": "module"', 'package-lock.json', 'app/src/', 'app/src/intake/']) {
    assert.ok(packages.includes(s), `missing «${s}» in the paquetes row`);
  }
});

test('CA-C3: the root README places app/src/contract, the #21 and #23 modules, permissions-api/ and front/', () => {
  const md = read('../../../README.md');
  const start = md.indexOf('## Repo structure');
  assert.ok(start >= 0, 'missing section «Repo structure»');
  const rest = md.slice(start + 3);
  const end = rest.indexOf('\n## ');
  const section = end >= 0 ? rest.slice(0, end) : rest;
  for (const s of [
    'app/', 'src/contract/', 'src/triage/', 'src/manager/', 'src/notifications/',
    'src/audit/', 'src/metrics/', 'permissions-api/', 'front/',
  ]) {
    assert.ok(section.includes(s), `missing «${s}»`);
  }
});

test('CA-31-13: the docs do not send you to run or read a separate intake/ package', () => {
  const files = [
    '../../../README.md',
    '../../README.md',
    '../../../front/README.md',
    '../../../docs/issue-workflow.md',
    '../../src/intake/README.md',
  ];
  for (const rel of files) {
    const md = read(rel);
    assert.ok(!/cd intake\b/.test(md), `${rel} says «cd intake»`);
    assert.ok(!/(^|[^/\w-])intake\/(src|test|fixtures|README|package)/.test(md), `${rel} points to a root intake/ folder`);
    assert.ok(!md.includes('`intake/`'), `${rel} names «\`intake/\`»`);
  }
});
