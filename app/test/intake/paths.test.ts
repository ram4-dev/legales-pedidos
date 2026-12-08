import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { insideRepo } from '../../src/intake/paths.ts';
import { SRC_INTAKE } from './test-paths.ts';

test('CA-G8: insideRepo accepts the root and its subfolders and rejects outside paths, even with a similar prefix', () => {
  const root = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
  assert.equal(insideRepo(root), true);
  assert.equal(insideRepo(join(root, 'app', 'src', 'intake', 'x.json')), true);
  assert.equal(insideRepo(realpathSync(tmpdir())), false);
  assert.equal(insideRepo(root + '-other'), false);
});

test('CA-G8: store.ts and credentials.ts use insideRepo and do not compute the repo root on their own', () => {
  for (const file of ['store.ts', join('sources', 'credentials.ts')]) {
    const text = readFileSync(join(SRC_INTAKE, file), 'utf8');
    assert.ok(text.includes('insideRepo'), `${file} does not use insideRepo`);
    assert.ok(text.includes("from '../paths.ts'") || text.includes("from './paths.ts'"), `${file} does not import paths.ts`);
    assert.ok(!text.includes("new URL('../../'"), `${file} computes the repo root`);
    assert.ok(!text.includes('root + sep'), `${file} compares against the repo root`);
  }
});
