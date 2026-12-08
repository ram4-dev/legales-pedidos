import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eml } from './helpers.ts';
import { APP, DEMO, SRC_INTAKE } from './test-paths.ts';

// Process E2E: node src/intake/cli.ts over temporary folders (CA-6, CA-I1, CA-I2, §3.4).

const DIRECTORY = JSON.stringify({ U01: 'laura.gomez@empresa.test' });

let root = '';
let empty = '';
let small = '';

function run(...args: string[]) {
  const r = spawnSync(process.execPath, ['src/intake/cli.ts', ...args], { cwd: APP, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'cli-'));
  empty = join(root, 'empty');
  small = join(root, 'small');
  await mkdir(empty);
  await writeFile(join(empty, 'directory.json'), DIRECTORY);
  await mkdir(join(small, 'email'), { recursive: true });
  await writeFile(join(small, 'directory.json'), DIRECTORY);
  await writeFile(
    join(small, 'email', 'm01.eml'),
    eml(
      [
        'From: Laura Gomez <laura.gomez@empresa.test>',
        'To: legales@empresa.test',
        'Date: Mon, 16 Nov 2026 12:10:00 +0000',
        'Message-ID: <m01@empresa.test>',
        'Subject: NDA con Acme',
        'Content-Type: text/plain; charset=utf-8',
      ],
      'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos',
    ),
  );
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

test('CA-6: empty inbox: code 0, `0 messages, 0 requests` and `No expected.json`', () => {
  const r = run(empty);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^0 messages, 0 requests$/m);
  assert.match(r.stdout, /No expected\.json/);
  assert.equal(r.stderr, '');
});

test('CA-6: missing path: code 1 and stderr with the path', () => {
  const path = join(root, 'no-exists');
  const r = run(path);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes(path), r.stderr);
  assert.equal(r.stdout, '');
});

test('CA-6: no directory.json: code 1 and stderr with the path', async () => {
  const noDirectory = join(root, 'no-directory');
  await mkdir(noDirectory);
  const r = run(noDirectory);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.includes(noDirectory), r.stderr);
  assert.equal(r.stdout, '');
});

test('CA-I2: no arguments, unknown option or --output without a value: usage on stderr, code 1, empty stdout', () => {
  for (const args of [[], ['--nothing', empty], [empty, '--output'], [empty, '--output='], ['--output']]) {
    const r = run(...args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.stderr, /Usage: node src\/cli\.ts <inbox> \[--output <file>\]/, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});

test('CA-I1: --output in a missing folder: code 1, summary printed and stderr with the path and the code', () => {
  const output = join(root, 'no-exists', 'report.json');
  const r = run(small, '--output', output);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^1 messages, 1 requests$/m);
  assert.equal(r.stderr.trim(), `Could not write ${output}: ENOENT`);
});

test('§3.4: small inbox with --output: keys in order, `evaluation: null` and summary on stdout', async () => {
  const output = join(root, 'report.json');
  const r = run(small, '--output', output);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^1 messages, 1 requests$/m);
  assert.match(r.stdout, /Referrals to Triage: 1/);

  const text = await readFile(output, 'utf8');
  assert.ok(text.endsWith('}\n'));
  assert.ok(text.startsWith('{\n  "readMessages": 1,'), '2-space indentation');
  const report = JSON.parse(text);
  assert.deepEqual(Object.keys(report), [
    'readMessages', 'readErrors', 'requests', 'merges', 'possibleDuplicates',
    'referrals', 'events', 'evaluation',
  ]);
  assert.equal(report.evaluation, null);
  assert.equal(report.requests[0].id, 'P-0001');
  assert.equal(report.requests[0].type, 'nda');
  assert.equal(report.requests[0].fields.counterparty, 'Acme Logística S.A.');
  assert.equal(report.events[0].action, 'request_created');
});

test('a relative --output resolves against the cwd and overwrites the file', async () => {
  const name = `report-test-${process.pid}.json`;
  const destination = join(APP, name);
  try {
    await writeFile(destination, 'old');
    const r = run(small, '--output', name);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(await readFile(destination, 'utf8')).readMessages, 1);
  } finally {
    await rm(destination, { force: true });
  }
});

test('demo (CA-24, CA-I3): code 0 with the c08 error, every summary section and the same JSON in two runs', async () => {
  const demo = DEMO;
  const a = join(root, 'demo-a.json');
  const b = join(root, 'demo-b.json');
  const r = run(demo, '--output', a);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.split('\n');
  for (const expected of [
    '19 messages, 11 requests',
    'Read errors: 1',
    '  chat/c08.json: unknown_author',
    'Requests by status: received 9, incomplete 2',
    'Requests by type: nda 5, supplier 3, document_review 2, unknown 1',
    'Merges: thread 3, id_in_subject 1, duplicate 4',
    'Possible duplicates: 1',
    '  P-0007 with P-0001',
    'Data requests: 6 (P-0004, P-0005, P-0006, P-0009, P-0010, P-0011)',
    'Referrals to Triage: 9',
    'Incomplete at end: P-0009 [term], P-0011 [type]',
    'Evaluation',
    '  Duplicates: tp 4, fp 0, fn 0, precision 1.00, recall 1.00',
    '  Possible duplicates: expected 1, marked 1, matching 1',
    '  Missing at entry: tp 8, fp 0, fn 0, precision 1.00, recall 1.00',
    '  Requests: expected 11, got 11, differences 0',
    '  Read errors: expected 1, got 1, matching 1',
  ]) {
    assert.ok(lines.includes(expected), `missing line "${expected}" in:\n${r.stdout}`);
  }

  assert.equal(run(demo, '--output', b).code, 0);
  const [ja, jb] = [await readFile(a, 'utf8'), await readFile(b, 'utf8')];
  assert.equal(ja, jb);
  const report = JSON.parse(ja);
  assert.equal(report.readMessages, 19);
  assert.equal(report.requests.length, 11);
  assert.deepEqual(report.readErrors, [{ file: 'chat/c08.json', reason: 'unknown_author' }]);
  assert.equal(report.evaluation.requests.differences.length, 0);
});

test('CA-S16: the CLI with --output creates no database even when INTAKE_BASE is set', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'cli-base-'));
  try {
    const r = spawnSync(
      process.execPath,
      [join(SRC_INTAKE, 'cli.ts'), DEMO, '--output', 'report.json'],
      { cwd: tmp, encoding: 'utf8', env: { ...process.env, INTAKE_BASE: join(tmp, 'base.sqlite') } },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(await readdir(tmp), ['report.json']);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('CA-S16: intake.ts, cli.ts, report.ts and overview.ts do not import node:sqlite or store.ts', async () => {
  for (const f of ['intake.ts', 'cli.ts', 'report.ts', 'overview.ts']) {
    const source = await readFile(join(SRC_INTAKE, f), 'utf8');
    assert.doesNotMatch(source, /node:sqlite/, f);
    assert.doesNotMatch(source, /store\.ts/, f);
  }
});
