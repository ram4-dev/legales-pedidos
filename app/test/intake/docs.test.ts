import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP, SRC_INTAKE } from './test-paths.ts';

const read = (path: string) => readFileSync(path, 'utf8');

test('CA-S5: the root .gitignore ignores *.sqlite, *.sqlite-*, *.db and *.db-*', () => {
  const lines = read(join(APP, '..', '.gitignore')).split(/\r?\n/).map((l) => l.trim());
  for (const pattern of ['*.sqlite', '*.sqlite-*', '*.db', '*.db-*']) {
    assert.ok(lines.includes(pattern), `missing ${pattern}`);
  }
});

test('CA-S19: the README documents INTAKE_BASE, the API, the out-of-order rule, that the database holds content and that it goes on approved infrastructure', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  for (const s of ['INTAKE_BASE', 'openStore', 'processNew', 'readCursor', 'approved infrastructure', '0600', 'content', 'out-of-order']) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
  assert.ok(!readme.includes('all the state lives in memory'));
});

test('CA-G32: the README explains the internal app, what to ask IT for, how to authorize, the variables and how to run receive', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  const strings = [
    'Receiving from Gmail', 'npm run authorize-gmail', 'npm run receive', '--once', '--interval', '--import',
    '--credentials', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_CREDENTIALS',
    'gmail.readonly', 'Internal', 'Desktop app', 'IT', 'chmod 600', 'Inbox', '500', 'invalid_refresh',
    'domain-wide delegation',
  ];
  for (const s of strings) assert.ok(readme.includes(s), `missing «${s}»`);
  assert.ok(readme.toLowerCase().includes('revoke'), 'missing «revoke»');
  assert.ok(!readme.includes('reading Gmail (#14)'));
  const pending = readme.slice(readme.indexOf('## Pending'));
  const line14 = pending.split(/\r?\n/).find((l) => l.includes('[#14]'));
  assert.ok(line14 !== undefined, 'missing the [#14] line in «Pending»');
  assert.ok(line14.includes('done'), 'the [#14] line in «Pending» does not say «done»');
});

test('CA-P23: the README marks #15 as done only as a simulated cycle, and does not promise variables or commands for a connection that does not exist', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  const pending = readme.slice(readme.indexOf('## Pending'));
  const line15 = pending.split(/\r?\n/).find((l) => l.includes('[#15]'));
  assert.ok(line15 !== undefined, 'missing the [#15] line in «Pending»');
  for (const s of ['done', 'simulated', 'gmail-notices.ts', 'no connection', 'receive', 'out of scope']) {
    assert.ok(line15.includes(s), `the [#15] line in «Pending» does not say «${s}»`);
  }
  const forbidden = [
    'GMAIL_' + 'PUBSUB', 'gcloud ' + 'pubsub', '--con' + '-avisos', 'scope' + '_faltante', 'sin_refresh' + '_token',
    'todavía no están ' + 'conectados', 'Avisos por ' + 'Pub/Sub', 'not connected ' + 'yet', 'Notices via ' + 'Pub/Sub',
    'GOCSPX' + '-', 'ya29' + '.', 'google' + 'usercontent', 'PRIVATE' + ' KEY',
  ];
  for (const word of forbidden) assert.ok(!readme.includes(word), `the README must not contain «${word}»`);
});

test('CA-C3: the Intake README documents readSince, invalid_cursor and that events carry no content', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  const start = readme.indexOf('## Persistent state (for connectors)');
  assert.ok(start >= 0, 'missing section «Persistent state (for connectors)»');
  const rest = readme.slice(start + 1);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  for (const s of ['readSince(cursor)', 'invalid_cursor', 'EventSource<IntakeEvent>', 'subject', 'body', 'field values', 'attachments', 'sourceId']) {
    assert.ok(section.includes(s), `missing «${s}» in «Persistent state (for connectors)»`);
  }
});
