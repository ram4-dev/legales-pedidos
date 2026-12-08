import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `missing row «${key}»`);
  return f;
};

const section = (md: string, title: string): string => {
  const i = md.indexOf(`${title}\n`);
  assert.ok(i >= 0, `missing section «${title}»`);
  const rest = md.slice(i + title.length);
  const j = rest.indexOf('\n## ');
  return j < 0 ? rest : rest.slice(0, j);
};

test('CA-F37: the root README explains how to run and walk through the flow, and its status is up to date', () => {
  const md = read('../../README.md');
  assert.ok(!md.includes('The code of the pieces is not there yet'));
  const launch = section(md, '## How to run it');
  for (const s of ['cd front && npm start', '127.0.0.1:8024', 'npm ci', 'cd app', 'cd permissions-api', 'playwright install chromium']) {
    assert.ok(launch.includes(s), `«How to run it» does not have «${s}»`);
  }
  const flow = section(md, '## How to walk through the flow');
  for (const s of ['laura', 'carla', 'pablo', 'beto', 'irene', 'diego', 'julia', 'T-INC', 'T-RESP', 'T-DUP-1', 'T-DUP-2']) {
    assert.ok(flow.includes(s), `«How to walk through the flow» does not have «${s}»`);
  }
  const f = row(md, 'Front');
  assert.ok(f.includes('cd front && npm start') && f.includes('front/') && f.includes('proxy'));
  assert.ok(row(md, 'App service').includes('app/src/server/'));
  for (const s of ['127.0.0.1:8023', '127.0.0.1:8022', 'APP_PORT', 'PERMISSIONS_PORT', 'SERVICES_SECRET']) assert.ok(launch.includes(s), `«How to run it» does not have «${s}»`);
  assert.ok(row(md, 'Intake').includes('Done: `cd app && npm run demo-intake`'));
  assert.ok(row(md, 'Triage').includes('Stateless mock in'));
  assert.ok(row(md, 'Request Manager').includes('In memory in'));
  assert.ok(row(md, 'App service').includes('GET /requests/{id}'));
  assert.ok(!row(md, 'Permissions API').includes('GET /requests/{id}'));
  const structure = section(md, '## Repo structure');
  const frontLine = structure.split(/\r?\n/).find((l) => l.startsWith('front/'));
  assert.ok(frontLine, 'missing front/ in the structure');
  assert.ok(!frontLine.includes('pending'));
});

test('CA-F38: front/README.md documents commands, port, Playwright, routes, roles and memory', () => {
  const md = read('../README.md');
  for (const s of [
    '`npm ci`', '`npm start`', '`npm run typecheck`', '`npm test`', '`npm run test:unit`', '`npm run test:e2e`', 'PORT', '8024',
    '1.64.1', 'npx playwright install chromium', 'X-User', 'GET /requests/{id}', 'admin', 'in memory',
    '/api/users', '/api/simulator/messages', '/api/legal/board', '/api/audit', '/api/metrics', '#1971c2',
  ]) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
});

test('CA-F38: docs/decisions.md documents the admin and keeps the 4-row table', () => {
  const md = read('../../docs/decisions.md');
  assert.ok(md.includes('**Demo admin.** Sees the audit, the metrics and all notices. On a request they are just another employee: 404 and never content.'));
  assert.ok(md.includes('Permissions API (status reads and, for whoever took the request, its content)'));
  const table = section(md, '## What each person sees of a request').split(/\r?\n/).filter((l) => l.startsWith('|'));
  assert.equal(table.length - 2, 4);
});

test('CA-F39: the rstack profile adds front/ to preparar, verificar and probar la PR, with two columns', () => {
  const md = read('../../docs/issue-workflow.md');
  const expected: [string, string[]][] = [
    ['preparar', ['`cd app && npm ci`', '`cd permissions-api && npm ci`', '`cd front && npm ci`', '`cd front && npx playwright install chromium`', '1.64.1']],
    ['verificar', [
      '`cd app && npm run typecheck && npm test`',
      '`cd permissions-api && npm run typecheck && npm test`',
      '`cd front && npm run typecheck && npm test`',
      '`cd app && npm run demo-intake` and the `front` E2E',
    ]],
    ['probar la PR', [
      '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
      '`(cd permissions-api && npm ci && npm test)`',
      '`(cd front && npm ci && npm test)`',
    ]],
  ];
  for (const [key, blocks] of expected) {
    const f = row(md, key);
    for (const b of blocks) assert.ok(f.includes(b), `missing ${b} in the ${key} row`);
    assert.equal(f.split('|').length, 4, `the ${key} row must have two columns`);
  }
});
