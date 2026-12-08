import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { insideRepo } from '../../src/intake/paths.ts';
import { openStore, InvalidBasePath } from '../../src/intake/store.ts';
import { InvalidCredentials, saveCredentials, readCredentials } from '../../src/intake/sources/credentials.ts';

// The repo root is found by content, not by counting levels: this way a counting mistake in paths.ts
// is not copied here (CA-31-2, CA-31-3, CA-31-4).
function repoRoot(): string {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!(existsSync(join(d, 'app', 'package.json')) && existsSync(join(d, 'front', 'package.json')))) {
    const top = dirname(d);
    assert.notEqual(top, d, 'repo root not found');
    d = top;
  }
  return realpathSync(d);
}

const ROOT = repoRoot();
const UNIQUE = `31-${process.pid}`;
const remove = (...paths: string[]) => {
  for (const r of paths) for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(r + suffix, { force: true });
};

test('CA-31-2: insideRepo is true for the root and for the repo front/, permissions-api/, docs/ and app/, and false for <root>-other and for a path outside the repo', () => {
  for (const path of [
    ROOT,
    join(ROOT, 'x.sqlite'),
    join(ROOT, 'front', 'x.sqlite'),
    join(ROOT, 'permissions-api', 'x.sqlite'),
    join(ROOT, 'docs', 'x.sqlite'),
    join(ROOT, 'app', 'x.sqlite'),
    join(ROOT, 'app', 'src', 'intake', 'x.json'),
  ]) {
    assert.equal(insideRepo(path), true, path);
  }
  for (const path of [ROOT + '-other', join(ROOT + '-other', 'x.sqlite'), realpathSync(tmpdir())]) {
    assert.equal(insideRepo(path), false, path);
  }
});

test('CA-31-3: openStore rejects with InvalidBasePath a database at the repo root and in front/, and does not create the file', () => {
  const paths = [join(ROOT, `status-${UNIQUE}.sqlite`), join(ROOT, 'front', `status-${UNIQUE}.sqlite`)];
  try {
    for (const path of paths) {
      assert.throws(() => { openStore(path).close(); }, (e: unknown) => e instanceof InvalidBasePath && e.message.includes('is inside the repo'), path);
      assert.equal(existsSync(path), false, path);
    }
  } finally {
    remove(...paths);
  }
});

test('CA-31-4: readCredentials and saveCredentials reject a file at the repo root and in front/ ("is inside the repo") and do not create it', () => {
  const paths = [join(ROOT, `cred-${UNIQUE}.json`), join(ROOT, 'front', `cred-${UNIQUE}.json`)];
  const three = { clientId: 'test-client-id', clientSecret: 'not-real-test-secret', refreshToken: 'not-real-test-refresh' };
  const inside = (e: unknown) => e instanceof InvalidCredentials && e.message.includes('is inside the repo');
  try {
    for (const path of paths) {
      assert.throws(() => saveCredentials(path, three), inside, `save ${path}`);
      assert.equal(existsSync(path), false, `save ${path}`);
      assert.throws(() => readCredentials(path, {}), inside, `read (missing) ${path}`);
      // With the file present (mode 0600, valid JSON) it is still rejected, for being inside the repo.
      writeFileSync(path, JSON.stringify(three), { mode: 0o600 });
      assert.throws(() => readCredentials(path, {}), inside, `read (exists) ${path}`);
      rmSync(path, { force: true });
    }
  } finally {
    remove(...paths);
  }
});
