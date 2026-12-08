import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The repo root is found by its content, not imported from paths.ts.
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

function sources(folder: string, extensions: string[]): string[] {
  const base = join(ROOT, folder);
  if (!existsSync(base)) return [];
  return readdirSync(base, { recursive: true, encoding: 'utf8' })
    .filter((rel) => !rel.split(/[\\/]/).includes('node_modules') && extensions.some((e) => rel.endsWith(e)))
    .map((rel) => join(base, rel));
}

test('CA-31-1: the Intake lives in app/src/intake and there is no intake/ folder or loose fixtures left', () => {
  assert.equal(existsSync(join(ROOT, 'intake')), false, 'delete intake/ (an unversioned node_modules is left)');
  for (const rel of [
    'app/src/intake/cli.ts', 'app/src/intake/paths.ts', 'app/src/intake/store.ts', 'app/src/intake/inbox.ts',
    'app/src/intake/README.md',
    'app/src/intake/fixtures/demo-inbox/directory.json', 'app/src/intake/fixtures/demo-inbox/expected.json',
    'app/test/intake/test-paths.ts',
  ]) {
    assert.ok(existsSync(join(ROOT, rel)), `missing ${rel}`);
  }
  assert.equal(existsSync(join(ROOT, 'app', 'fixtures')), false, 'app/fixtures must not exist');
  assert.equal(existsSync(join(ROOT, 'app', 'test', 'intake', 'fixtures')), false, 'app/test/intake/fixtures must not exist');
});

test('CA-31-6: no .ts in app/src/intake or app/test/intake imports the contract through a root path', () => {
  const fromRoot = /from '(\.\.\/)+app\//;
  const files = [...sources('app/src/intake', ['.ts']), ...sources('app/test/intake', ['.ts'])];
  assert.ok(files.length > 40, `only ${files.length} files were checked`);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), fromRoot, file);
  }
  for (const name of ['types.ts', 'events.ts', 'store.ts']) {
    const text = readFileSync(join(ROOT, 'app', 'src', 'intake', name), 'utf8');
    assert.ok(text.includes("from '../contract/"), `${name} does not import the contract with '../contract/'`);
  }
});

test('CA-31-12: no .ts in app/, front/ or permissions-api/ points to a root intake/ folder', () => {
  const toSeparateIntake = new RegExp('\\.\\./intake/' + '(src|fixtures|test)\\b');
  const files = [
    'app/src', 'app/test', 'front/src', 'front/test', 'front/e2e', 'permissions-api/src', 'permissions-api/test',
  ].flatMap((folder) => sources(folder, ['.ts', '.tsx']));
  assert.ok(files.length > 100, `only ${files.length} files were checked`);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), toSeparateIntake, file);
  }
});
