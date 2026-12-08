import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// app and the permissions API share only the neutral contract at the root (contract/). app/src imports nothing from
// permissions-api and does not have the permission rules: to know what each person sees, it asks the API.
const SRC = new URL('../../src/', import.meta.url);
const sources = (): { name: string; text: string }[] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.ts')).map((name) => ({ name, text: readFileSync(new URL(name, SRC), 'utf8') }));

test('independence: app/src imports nothing from permissions-api', () => {
  for (const { name, text } of sources()) assert.doesNotMatch(text, /from\s+'[^']*permissions-api\//, name);
});

test('independence: app/src does not have the permission rules', () => {
  for (const { name, text } of sources()) {
    for (const rule of [/\bfunction roleOn\b/, /\bWHAT_SEES\b/, /\bfunction visibleFields\b/, /\bfunction canAccess\b/, /\bfunction decideVisible\b/]) {
      assert.doesNotMatch(text, rule, `${name}: ${String(rule)}`);
    }
  }
});
