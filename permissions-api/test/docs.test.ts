import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `missing row «${key}»`);
  return f;
};

test('CA-P2: the profile adds permissions-api to preparar, verificar and probar la PR without changing app\'s commands', () => {
  const md = read('../../docs/issue-workflow.md');
  const expected: [string, string[]][] = [
    ['preparar', ['`cd app && npm ci`', '`cd permissions-api && npm ci`']],
    [
      'verificar',
      [
        '`cd app && npm run typecheck && npm test`',
        '`cd permissions-api && npm run typecheck && npm test`',
      ],
    ],
    [
      'probar la PR',
      [
        '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
        '`(cd permissions-api && npm ci && npm test)`',
      ],
    ],
  ];
  for (const [key, blocks] of expected) {
    const f = row(md, key);
    for (const b of blocks) assert.ok(f.includes(b), `missing ${b} in the ${key} row`);
    assert.equal(f.split('|').length, 4, `the ${key} row must have two columns`);
  }
});

test('CA-P3: the permissions-api README documents commands, PORT, the rules per role, the audit and that it listens only on 127.0.0.1', () => {
  const md = read('../README.md');
  for (const s of [
    '`npm ci`', '`npm run typecheck`', '`npm test`', '`npm start`', 'PORT', '8022', 'X-User', 'visibleFields',
    'EventSource<PermissionsEvent>', 'readSince', 'invalid_cursor', '127.0.0.1', 'Deny by default', 'only in memory',
    'It has no public routes', '../app/README.md#querying-a-request',
  ]) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
  for (const [role, example] of [['requester', '`ana` on `P-0003`'], ['legal_assignee', '`carla` on `P-0004`'], ['legal_other', '`julia` on `P-0004`']]) {
    assert.ok(md.includes(`| ${role} | ${example} |`), `missing the ${role} row in the fields-per-role table`);
  }
  assert.ok(md.includes('| other_employee (the admin too) | `beto` on `P-0003` | none |'));
  for (const old of ['http://127.0.0.1:8022/requests/', 'APP_URL', '/internal/requests/', '## Pending']) assert.ok(!md.includes(old), `leftover «${old}»`);
});

test('CA-H23: the permissions-api README explains how to run it, the signature, the internal routes and the notices', () => {
  const md = read('../README.md');
  for (const s of [
    '## Running it',
    'SERVICES_SECRET=<secret> npm start',
    'x-service-signature',
    't=<unix s>,f=<hex>',
    'HMAC-SHA-256',
    'v1\\n<METHOD>\\n<path with query>\\n<t>',
    '60 s',
    'never travels',
    '/internal/permissions/events?since=<cursor>',
    '/internal/permissions/fields',
    '"summary":null',
    'httpEventSource',
    'httpDecider',
    'permissions-api: invalid PORT',
    'permissions-api: missing SERVICES_SECRET',
    'permissions-api: invalid SERVICES_SECRET',
    'does not need app\'s address',
  ]) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
  assert.ok(!md.includes('uses the contract\'s fictitious users and summaries'));
  assert.ok(!md.includes('audit endpoint'));
  assert.ok(!md.includes('x-secret-service'));
  assert.ok(!md.includes('permissions-api: app is not responding'));
});

test('CA-P3: the root README marks the permissions API as done, with its command', () => {
  const md = read('../../README.md');
  const f = row(md, 'Permissions API');
  assert.ok(f.includes('cd permissions-api && npm start'));
  assert.ok(!f.includes('pending'));
});

test('CA-U32: the permissions-api README documents the internal queries with examples, the cap, the v2 signature and the listing event', () => {
  const md = read('../README.md');
  for (const s of [
    '## Internal queries from app', 'POST /internal/permissions/visible', 'POST /internal/permissions/access',
    '{"kind":"ok","visible":[', '{"kind":"allowed"}', '{"kind":"denied"}', '1 MiB',
    'v2\\n<METHOD>\\n<path>\\n<t>\\n<sha256 of the body>', '`listing`', 'permissions-api: internal query outside the contract',
  ]) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
  const outside = md.split('## Out of v1')[1] ?? '';
  assert.ok(outside.length > 0 && !outside.includes('batch queries'));
});
