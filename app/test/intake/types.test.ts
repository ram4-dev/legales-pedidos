import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message } from './helpers.ts';
import { APP, SRC_INTAKE } from './test-paths.ts';

test('message({}) returns the defaults', () => {
  const m = message({});
  assert.equal(m.channel, 'email');
  assert.equal(m.sender, 'laura.gomez@empresa.test');
  assert.equal(m.receivedAt, '2026-11-16T13:00:00.000Z');
  assert.equal(m.body, '');
  assert.deepEqual(m.sourceThread, []);
  assert.deepEqual(m.attachments, []);
  assert.equal(m.subject, undefined);
  assert.ok(m.sourceId.length > 0);
});

test('undefined keys in the partial do not override the defaults', () => {
  assert.equal(message({ channel: undefined }).channel, 'email');
});

test('the default sourceId is unique across calls', () => {
  assert.notEqual(message({}).sourceId, message({}).sourceId);
});

test('the partial overrides the defaults', () => {
  const m = message({ channel: 'chat', sourceId: 'chat:c01', body: 'hola' });
  assert.equal(m.channel, 'chat');
  assert.equal(m.sourceId, 'chat:c01');
  assert.equal(m.body, 'hola');
  assert.equal(m.sender, 'laura.gomez@empresa.test');
});

// --- criteria checked at runtime / typecheck ---
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventDetail, ReadError, IntakeStatus, AuditEvent } from '../../src/intake/types.ts';

test('types.ts contains no any or TODO', () => {
  const src = readFileSync(join(SRC_INTAKE, 'types.ts'), 'utf8');
  assert.doesNotMatch(src, /\bany\b/);
  assert.doesNotMatch(src, /TODO/);
});

test('app/.gitignore ignores node_modules/ and the Intake reports', () => {
  const lines = readFileSync(join(APP, '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
  for (const pattern of ['node_modules/', 'report.json', 'test-report-*.json']) {
    assert.ok(lines.includes(pattern), `missing ${pattern}`);
  }
});

test('package-lock.json exists', () => {
  assert.ok(readFileSync(join(APP, 'package-lock.json'), 'utf8').length > 0);
});

test('EventDetail is closed (checked by typecheck)', () => {
  // @ts-expect-error body is not an allowed key
  const a: EventDetail = { body: 'x' };
  // @ts-expect-error subject is not an allowed key
  const b: EventDetail = { subject: 'x' };
  // @ts-expect-error attachments is not an allowed key
  const c: EventDetail = { attachments: [] };
  const ok: EventDetail = { sourceId: 'email:m01', channel: 'email' };
  assert.ok(a && b && c && ok);
});

test('EventDetail rejects an IncomingMessage variable (checked by typecheck)', () => {
  const m = message({});
  // @ts-expect-error an IncomingMessage variable is not an EventDetail
  const d: EventDetail = m;
  // @ts-expect-error nor is a spread of IncomingMessage
  const e: AuditEvent = { at: 'x', actor: 'intake', requestId: 'p', action: 'request_created', detail: m };
  assert.ok(d && e);
});

test('statuses and reasons are closed unions (checked by typecheck)', () => {
  // @ts-expect-error status outside the set
  const e: IntakeStatus = 'other';
  // @ts-expect-error reason outside the set
  const l: ReadError = { file: 'email/m01.eml', reason: 'other' };
  const ok: ReadError = { file: 'email/m01.eml', reason: 'invalid_eml' };
  assert.ok(e && l && ok);
});

// --- CA-C8: the vocabulary has a single owner ---
import type { AuditAction, Channel, MergeReason, FieldName, KnownType, RequestType } from '../../src/intake/types.ts';
import type * as Vocabulary from '../../src/contract/index.ts';

test('CA-C8: types.ts re-exports the contract vocabulary and does not redefine it (typecheck and source)', () => {
  // @ts-expect-error the contract does not accept this channel
  const channel: Channel = 'fax';
  // @ts-expect-error the contract does not accept this action
  const action: AuditAction = 'other';
  const equal: [Channel, RequestType, KnownType, MergeReason, FieldName, AuditAction] =
    ['chat', 'nda', 'supplier', 'thread', 'term', 'request_created'];
  const fromContract: [Vocabulary.Channel, Vocabulary.RequestType, Vocabulary.KnownType, Vocabulary.MergeReason, Vocabulary.FieldName, Vocabulary.IntakeAction] = equal;
  assert.ok(channel && action && fromContract);

  const src = readFileSync(join(SRC_INTAKE, 'types.ts'), 'utf8');
  assert.match(src, /export type \{[^}]*\} from '\.\.\/contract\/index\.ts'/);
  for (const name of ['Channel', 'RequestType', 'KnownType', 'IntakeStatus', 'MergeReason', 'FieldName']) {
    assert.doesNotMatch(src, new RegExp(`export type ${name}\\s*=`));
  }
  assert.match(src, /export type AuditAction = IntakeAction;/);
  assert.doesNotMatch(src, /export type AuditAction =\s*\|/);
});
