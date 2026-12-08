import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readEmail, ReadFailure } from '../../../src/intake/readers/email.ts';

const PDF = 'PDF ficticio 1234';
const PDF_B64 = Buffer.from(PDF).toString('base64');
const PDF_SHA = createHash('sha256').update(PDF).digest('hex');

function eml(headers: string[], body = 'Hola, necesito un NDA.'): string {
  return [...headers, '', body, ''].join('\r\n');
}

const BASE = [
  'From: "Laura Gómez" <Laura.Gomez@Empresa.TEST>',
  'To: legales@empresa.test',
  'Date: Mon, 16 Nov 2026 10:00:00 -0300',
  'Message-ID: <M01@empresa.test>',
  'Subject: =?UTF-8?Q?NDA_con_Acme?=',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
];

async function reasonOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    assert.ok(e instanceof ReadFailure, 'must throw ReadFailure');
    return e.reason;
  }
  assert.fail('did not throw');
}

test('reads sender, date, Message-ID, thread, subject, text and attachment with hash', async () => {
  const limit = 'LIMIT_01';
  const raw = [
    'From: "Laura Gómez" <Laura.Gomez@Empresa.TEST>',
    'To: legales@empresa.test',
    'Date: Mon, 16 Nov 2026 10:00:00 -0300',
    'Message-ID: <M01@empresa.test>',
    'In-Reply-To: <m00@empresa.test>',
    'References: <m00@empresa.test>  <mm@empresa.test>',
    'Subject: =?UTF-8?Q?NDA_con_Acme?=',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${limit}"`,
    '',
    `--${limit}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Hola, necesito un NDA.',
    `--${limit}`,
    'Content-Type: application/pdf; name="../../x/evil.pdf"',
    'Content-Disposition: attachment; filename="../../x/evil.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    PDF_B64,
    `--${limit}--`,
    '',
  ].join('\r\n');

  const m = await readEmail('m01.eml', raw);

  assert.deepEqual(m, {
    channel: 'email',
    sourceId: 'M01@empresa.test',
    sourceThread: ['m00@empresa.test', 'mm@empresa.test'],
    sender: 'laura.gomez@empresa.test',
    receivedAt: '2026-11-16T13:00:00.000Z',
    subject: 'NDA con Acme',
    body: 'Hola, necesito un NDA.',
    attachments: [{ name: 'evil.pdf', mimeType: 'application/pdf', sha256: PDF_SHA, bytes: PDF.length }],
  });
  assert.equal('content' in (m.attachments[0] ?? {}), false);
});

test('accepts the content as bytes and as text', async () => {
  const raw = eml(BASE);
  const fromText = await readEmail('a.eml', raw);
  const fromBytes = await readEmail('a.eml', new TextEncoder().encode(raw));
  assert.deepEqual(fromBytes, fromText);
});

test('without a subject there is no subject key', async () => {
  const m = await readEmail('a.eml', eml(BASE.filter((l) => !l.startsWith('Subject'))));
  assert.equal('subject' in m, false);
  assert.equal(m.body.trim(), 'Hola, necesito un NDA.');
});

test('without Message-ID it uses eml:<file>', async () => {
  const m = await readEmail('m07.eml', eml(BASE.filter((l) => !l.startsWith('Message-ID'))));
  assert.equal(m.sourceId, 'eml:m07.eml');
});

test('In-Reply-To with several IDs and repeats in References are deduplicated', async () => {
  const m = await readEmail('a.eml', eml([...BASE, 'In-Reply-To: <a@empresa.test> <b@empresa.test>', 'References: <b@empresa.test> <c@empresa.test>']));
  assert.deepEqual(m.sourceThread, ['a@empresa.test', 'b@empresa.test', 'c@empresa.test']);
});

test('without From it throws no_sender', async () => {
  const reason = await reasonOf(readEmail('a.eml', eml(BASE.filter((l) => !l.startsWith('From')))));
  assert.equal(reason, 'no_sender');
});

test('a group From or one without an address throws no_sender', async () => {
  const noFrom = BASE.filter((l) => !l.startsWith('From'));
  assert.equal(await reasonOf(readEmail('a.eml', eml(['From: Equipo: a@empresa.test, b@empresa.test;', ...noFrom]))), 'no_sender');
  assert.equal(await reasonOf(readEmail('a.eml', eml(['From: Laura', ...noFrom]))), 'no_sender');
});

test('without Date it throws no_date', async () => {
  const reason = await reasonOf(readEmail('a.eml', eml(BASE.filter((l) => !l.startsWith('Date')))));
  assert.equal(reason, 'no_date');
});

test('an unparseable Date throws no_date', async () => {
  const headers = BASE.map((l) => (l.startsWith('Date') ? 'Date: no es una fecha' : l));
  assert.equal(await reasonOf(readEmail('a.eml', eml(headers))), 'no_date');
});

test('a failing parser throws invalid_eml without exposing the content', async () => {
  // 300 levels of nested multipart exceed the postal-mime maximum (EMAXNESTINGDEPTH).
  const levels = 300;
  const lines = ['From: laura.gomez@empresa.test', 'Date: Mon, 16 Nov 2026 10:00:00 -0300', 'MIME-Version: 1.0'];
  for (let i = 0; i < levels; i += 1) {
    lines.push(`Content-Type: multipart/mixed; boundary="b${i}"`, '', `--b${i}`);
  }
  lines.push('Content-Type: text/plain', '', 'x');
  try {
    await readEmail('deep.eml', lines.join('\r\n'));
    assert.fail('did not throw');
  } catch (e) {
    assert.ok(e instanceof ReadFailure);
    assert.equal(e.reason, 'invalid_eml');
    assert.equal(e.message, 'invalid_eml');
  }
});

test('comma-separated IDs in In-Reply-To and References are split', async () => {
  const m = await readEmail('a.eml', eml([...BASE, 'In-Reply-To: <a@x>,<b@x>', 'References: <b@x>, <c@x>']));
  assert.deepEqual(m.sourceThread, ['a@x', 'b@x', 'c@x']);
});
