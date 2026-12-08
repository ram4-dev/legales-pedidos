import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SRC_INTAKE } from './test-paths.ts';
import { classify } from '../../src/intake/classify.ts';
import { extractFields } from '../../src/intake/extract.ts';
import {
  cleanBody, sameCounterparty, normalizeText, words, counterpartyTokens,
} from '../../src/intake/normalize.ts';

const MODULES = ['normalize', 'classify', 'extract', 'validate'];
// A group with a quantifier inside followed by a quantifier outside.
const NESTED = /\((?:\?:)?[^()]*[*+}][^()]*\)[*+{]/g;

test('no quantified groups with a quantifier inside (scan of `src/`)', () => {
  for (const module of MODULES) {
    const source = readFileSync(join(SRC_INTAKE, `${module}.ts`), 'utf8');
    const matches = [...source.matchAll(NESTED)].map((m) => m[0]);
    assert.deepEqual(matches, [], `${module}.ts`);
  }
});

test('the heuristic detects a sample nested regex', () => {
  const example = String.raw`/^(?:[A-Z]+\s+)+$/`;
  assert.equal([...example.matchAll(NESTED)].length, 1);
});

const HOSTILE: readonly [string, string][] = [
  ['Aaaa x20000', 'Aaaa '.repeat(20000)],
  ['con Aaaa x20000', 'con Aaaa '.repeat(20000)],
  ['para x20000', 'para '.repeat(20000)],
  ['spaces + para', ' '.repeat(100000) + 'para'],
];

test('hostile inputs of 100,000 characters finish in under 500 ms', () => {
  const functions: [string, (t: string) => unknown][] = [
    ['extractFields', extractFields],
    ['classify', classify],
    ['normalizeText', normalizeText],
    ['cleanBody', cleanBody],
    ['words', words],
    ['counterpartyTokens', counterpartyTokens],
    ['sameCounterparty', (t) => sameCounterparty(t, t)],
  ];
  for (const [entryName, entry] of HOSTILE) {
    assert.ok(entry.length >= 100000, entryName);
    for (const [functionName, fn] of functions) {
      const start = performance.now();
      fn(entry);
      const ms = performance.now() - start;
      assert.ok(ms < 500, `${functionName} with ${entryName}: ${Math.round(ms)} ms`);
    }
  }
});
