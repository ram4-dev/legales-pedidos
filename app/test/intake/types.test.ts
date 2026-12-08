import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message } from './helpers.ts';
import { APP, SRC_INTAKE } from './test-paths.ts';

test('mensaje({}) devuelve los valores por defecto', () => {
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

test('claves undefined del parcial no pisan los valores por defecto', () => {
  assert.equal(message({ channel: undefined }).channel, 'email');
});

test('idOrigen por defecto es único entre llamadas', () => {
  assert.notEqual(message({}).sourceId, message({}).sourceId);
});

test('el parcial pisa los valores por defecto', () => {
  const m = message({ channel: 'chat', sourceId: 'chat:c01', body: 'hola' });
  assert.equal(m.channel, 'chat');
  assert.equal(m.sourceId, 'chat:c01');
  assert.equal(m.body, 'hola');
  assert.equal(m.sender, 'laura.gomez@empresa.test');
});

// --- criterios verificables en runtime / typecheck ---
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventDetail, ReadError, IntakeStatus, AuditEvent } from '../../src/intake/types.ts';

test('tipos.ts no contiene any ni TODO', () => {
  const src = readFileSync(join(SRC_INTAKE, 'types.ts'), 'utf8');
  assert.doesNotMatch(src, /\bany\b/);
  assert.doesNotMatch(src, /TODO/);
});

test('.gitignore de app/ ignora node_modules/ y los reportes del Intake', () => {
  const lines = readFileSync(join(APP, '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
  for (const pattern of ['node_modules/', 'report.json', 'test-report-*.json']) {
    assert.ok(lines.includes(pattern), `falta ${pattern}`);
  }
});

test('package-lock.json existe', () => {
  assert.ok(readFileSync(join(APP, 'package-lock.json'), 'utf8').length > 0);
});

test('DetalleEvento es cerrado (verificado por typecheck)', () => {
  // @ts-expect-error cuerpo no es clave permitida
  const a: EventDetail = { body: 'x' };
  // @ts-expect-error asunto no es clave permitida
  const b: EventDetail = { subject: 'x' };
  // @ts-expect-error adjuntos no es clave permitida
  const c: EventDetail = { attachments: [] };
  const ok: EventDetail = { sourceId: 'email:m01', channel: 'email' };
  assert.ok(a && b && c && ok);
});

test('DetalleEvento rechaza una variable MensajeEntrante (verificado por typecheck)', () => {
  const m = message({});
  // @ts-expect-error una variable MensajeEntrante no es un DetalleEvento
  const d: EventDetail = m;
  // @ts-expect-error el spread de MensajeEntrante tampoco
  const e: AuditEvent = { at: 'x', actor: 'intake', requestId: 'p', action: 'request_created', detail: m };
  assert.ok(d && e);
});

test('estados y motivos son uniones cerradas (verificado por typecheck)', () => {
  // @ts-expect-error estado fuera del conjunto
  const e: IntakeStatus = 'other';
  // @ts-expect-error motivo fuera del conjunto
  const l: ReadError = { file: 'email/m01.eml', reason: 'other' };
  const ok: ReadError = { file: 'email/m01.eml', reason: 'invalid_eml' };
  assert.ok(e && l && ok);
});

// --- CA-C8: el vocabulario tiene un solo dueño ---
import type { AuditAction, Channel, MergeReason, FieldName, KnownType, RequestType } from '../../src/intake/types.ts';
import type * as Vocabulary from '../../src/contract/index.ts';

test('CA-C8: tipos.ts re-exporta el vocabulario del contrato y no lo redefine (typecheck y fuente)', () => {
  // @ts-expect-error el contrato no acepta este canal
  const channel: Channel = 'fax';
  // @ts-expect-error el contrato no acepta esta acción
  const action: AuditAction = 'other';
  const equal: [Channel, RequestType, KnownType, MergeReason, FieldName, AuditAction] =
    ['chat', 'nda', 'supplier', 'thread', 'term', 'request_created'];
  const fromContract: [Vocabulary.Channel, Vocabulary.RequestType, Vocabulary.KnownType, Vocabulary.MergeReason, Vocabulary.FieldName, Vocabulary.IntakeAction] = equal;
  assert.ok(channel && action && fromContract);

  const src = readFileSync(join(SRC_INTAKE, 'types.ts'), 'utf8');
  assert.match(src, /export type \{[^}]*\} from '\.\.\/contract\/index\.ts'/);
  for (const name of ['Canal', 'RequestType', 'KnownType', 'IntakeStatus', 'MergeReason', 'FieldName']) {
    assert.doesNotMatch(src, new RegExp(`export type ${name}\\s*=`));
  }
  assert.match(src, /export type AuditAction = IntakeAction;/);
  assert.doesNotMatch(src, /export type AuditAction =\s*\|/);
});
