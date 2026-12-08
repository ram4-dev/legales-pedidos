import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envWithoutGmail, fetchGoogle, browser } from './fake-mailbox.ts';
import type { GoogleRequest, GoogleResponse as Response } from './fake-mailbox.ts';
import { APP, SRC_INTAKE } from './test-paths.ts';
import { authorizeGmail, USAGE } from '../../src/intake/authorize-gmail.ts';

const CLIENT_ENV = { GMAIL_CLIENT_ID: 'test-client-id', GMAIL_CLIENT_SECRET: 'not-real-test-secret' };
const ACCOUNT = ['--account', 'legales@empresa.test'];

interface Run { code: number; output: string[]; error: string[]; requests: GoogleRequest[] }

// authorize-gmail in process: when the URL comes out, the "browser" calls back to the loopback.
async function run(argv: string[], env: NodeJS.ProcessEnv, o: { exchange?: Response; back?: (p: URLSearchParams) => void } = {}): Promise<Run> {
  const output: string[] = [];
  const error: string[] = [];
  const google = fetchGoogle(o.exchange === undefined ? {} : { exchange: o.exchange });
  const code = await authorizeGmail(argv, {
    env,
    output: (t) => {
      output.push(t);
      if (t.startsWith('https://accounts.google.com/')) void browser(t, o.back);
    },
    error: (t) => { error.push(t); },
    fetch: google,
    wait: 2000,
  });
  return { code, output, error, requests: google.requests };
}

function withTmp(fn: (tmp: string) => Promise<void>): () => Promise<void> {
  return async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
    try {
      await fn(tmp);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  };
}

const spawnProcess = (args: string[], env: NodeJS.ProcessEnv) =>
  spawnSync(process.execPath, ['src/intake/authorize-gmail.ts', ...args], { cwd: APP, encoding: 'utf8', env });

test('CA-G2: authorize-gmail saves clientId, clientSecret and refreshToken with mode 0600 and prints only the URL and the path', withTmp(async (tmp) => {
  const path = join(tmp, 'gmail.json');
  const r = await run([...ACCOUNT, '--credentials', path], CLIENT_ENV);
  assert.deepEqual(r.error, []);
  assert.equal(r.code, 0);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {
    clientId: 'test-client-id', clientSecret: 'not-real-test-secret', refreshToken: 'not-real-test-refresh',
  });
  assert.deepEqual(readdirSync(tmp), ['gmail.json']);
  assert.equal(r.output.length, 3);
  assert.equal(r.output[0], 'Open this URL in the browser and sign in as legales@empresa.test (maximum wait: 5 minutes):');
  assert.ok(r.output[1]?.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  assert.equal(r.output[2], `Authorization saved to ${path} (permissions 0600). You can now run npm run receive.`);
}));

test('CA-G3: if authorization fails the credentials file is neither created nor changed', withTmp(async (tmp) => {
  const path = join(tmp, 'gmail.json');
  writeFileSync(path, `${JSON.stringify({ clientId: 'test-client-id', clientSecret: 'not-real-test-secret' }, null, 2)}\n`, { mode: 0o600 });
  const before = readFileSync(path);
  const rejection = await run([...ACCOUNT, '--credentials', path], {}, { exchange: { status: 400, body: { error: 'invalid_grant' } } });
  assert.equal(rejection.code, 1);
  assert.deepEqual(rejection.error, ['Authorization failed: rejected_exchange']);
  assert.deepEqual(readFileSync(path), before);
  assert.deepEqual(readdirSync(tmp), ['gmail.json']);

  const fresh = join(tmp, 'fresh', 'gmail.json');
  mkdirSync(join(tmp, 'fresh'));
  const state = await run([...ACCOUNT, '--credentials', fresh], CLIENT_ENV, { back: (p) => p.set('state', 'other-state') });
  assert.equal(state.code, 1);
  assert.deepEqual(state.error, ['Authorization failed: different_state']);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(readdirSync(join(tmp, 'fresh')), []);
}));

test('CA-G4: without --account, with unknown options or with no credentials path it exits with 1; an invalid destination or a missing client id fails before opening the server', withTmp(async (tmp) => {
  for (const args of [[], ['--account', 'no-at'], [...ACCOUNT, '--x'], [...ACCOUNT, 'positional'], ['--account', '']]) {
    const r = spawnProcess([...args, '--credentials', join(tmp, 'gmail.json')], envWithoutGmail());
    assert.equal(r.status, 1, JSON.stringify(args));
    assert.equal(r.stdout, '', JSON.stringify(args));
    assert.equal(r.stderr.trim(), USAGE, JSON.stringify(args));
  }
  const noPath = spawnProcess(ACCOUNT, envWithoutGmail());
  assert.equal(noPath.status, 1);
  assert.equal(noPath.stdout, '');
  assert.match(noPath.stderr, /--credentials/);
  assert.match(noPath.stderr, /GMAIL_CREDENTIALS/);
  assert.deepEqual(readdirSync(tmp), []);

  const inRepo = fileURLToPath(new URL('../test-gmail.json', import.meta.url));
  const folder = join(tmp, 'folder');
  mkdirSync(folder);
  const cases = [
    { path: inRepo, env: CLIENT_ENV, names: [inRepo, 'inside the repo'] },
    { path: join(tmp, 'no-exists', 'gmail.json'), env: CLIENT_ENV, names: [join(tmp, 'no-exists', 'gmail.json'), 'ENOENT'] },
    { path: folder, env: CLIENT_ENV, names: [folder, 'is not a regular file'] },
    { path: join(tmp, 'gmail.json'), env: { GMAIL_CLIENT_SECRET: 'not-real-test-secret' }, names: [join(tmp, 'gmail.json'), 'GMAIL_CLIENT_ID'] },
  ];
  for (const c of cases) {
    const r = await run([...ACCOUNT, '--credentials', c.path], c.env);
    assert.equal(r.code, 1, c.path);
    assert.deepEqual(r.output, [], `${c.path}: the URL was not printed`);
    assert.deepEqual(r.requests, [], c.path);
    assert.equal(r.error.length, 1, c.path);
    for (const s of c.names) assert.ok(r.error[0]?.includes(s), `${c.path}: the error names ${s}`);
  }
  assert.equal(existsSync(inRepo), false);
  assert.deepEqual(readdirSync(tmp), ['folder']);
  assert.deepEqual(readdirSync(folder), []);
}));

test('CA-G33: package.json defines receive and authorize-gmail and adds no dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>; dependencies: Record<string, string>;
  };
  assert.equal(pkg.scripts.receive, 'node src/intake/receive.ts');
  assert.equal(pkg.scripts['authorize-gmail'], 'node src/intake/authorize-gmail.ts');
  assert.deepEqual(Object.keys(pkg.dependencies), ['postal-mime']);
  // API URLs (gmail.googleapis.com) are fine: what is forbidden is importing the Google SDKs.
  const sdk = /['"](googleapis|google-auth-library)(\/[^'"]*)?['"]/;
  let reviewed = 0;
  for (const rel of readdirSync(SRC_INTAKE, { recursive: true, encoding: 'utf8' })) {
    if (!rel.endsWith('.ts')) continue;
    reviewed += 1;
    assert.doesNotMatch(readFileSync(join(SRC_INTAKE, rel), 'utf8'), sdk, rel);
  }
  assert.ok(reviewed > 10);
});
