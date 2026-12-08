import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO } from './test-paths.ts';
import { readInbox } from '../../src/intake/inbox.ts';
import { evaluate } from '../../src/intake/evaluate.ts';
import { processInbox } from '../../src/intake/intake.ts';
import type { FieldName } from '../../src/intake/types.ts';

// E2E de disco: la bandeja de demo leída, procesada y evaluada (CA-1 a CA-21 y CA-23, 04 «Bandeja de demo»).


async function run() {
  const { messages, errors, expected } = await readInbox(DEMO);
  const result = processInbox(messages);
  assert.ok(expected, 'la demo trae esperado.json');
  return { messages, errors, expected, result, evaluation: evaluate(result, errors, expected) };
}

test('CA-1…CA-5: lee 19 mensajes y 1 error (c08 autor_desconocido); m03 y c03 con el mismo sha256; m05, m10 y c06 con hiloOrigen', async () => {
  const { messages, errors } = await readInbox(DEMO);
  assert.equal(messages.length, 19);
  assert.deepEqual(errors, [{ file: 'chat/c08.json', reason: 'unknown_author' }]);
  const by = (id: string) => {
    const m = messages.find((x) => x.sourceId === id);
    assert.ok(m, `falta ${id}`);
    return m;
  };
  assert.equal(by('m03@empresa.test').attachments[0]?.sha256, by('chat:c03').attachments[0]?.sha256);
  assert.equal(by('m03@empresa.test').attachments[0]?.name, 'contrato-gamma.pdf');
  assert.notEqual(by('m10@empresa.test').attachments[0]?.sha256, by('m03@empresa.test').attachments[0]?.sha256);
  assert.deepEqual(by('m05@empresa.test').sourceThread, ['m04@empresa.test']);
  assert.deepEqual(by('m10@empresa.test').sourceThread, ['m09@empresa.test']);
  assert.deepEqual(by('chat:c06').sourceThread, ['chat:c05']);
  assert.deepEqual(by('m01@empresa.test').sourceThread, []);
  assert.equal(by('m01@empresa.test').receivedAt, '2026-11-16T12:10:00.000Z');
  assert.equal(by('m11@empresa.test').receivedAt, '2026-11-26T12:30:00.000Z');
  assert.equal(by('chat:c05').sender, 'laura.gomez@empresa.test');
  assert.ok(messages.every((m) => m.sender.endsWith('@empresa.test')));
});

test('CA-7…CA-21: 11 pedidos P-0001..P-0011; fusiones 4 duplicado (m11 incluido), 3 hilo, 1 id_en_asunto; 1 posible duplicado; 9 derivaciones; 6 con faltantes al ingresar; incompletos P-0009 y P-0011', async () => {
  const { result: r } = await run();
  assert.deepEqual(r.requests.map((p) => p.id), Array.from({ length: 11 }, (_, i) => `P-${String(i + 1).padStart(4, '0')}`));
  assert.deepEqual(r.requests.map((p) => p.messages[0]), [
    'm01@empresa.test', 'm02@empresa.test', 'm03@empresa.test', 'm04@empresa.test', 'chat:c04', 'chat:c05',
    'm07@empresa.test', 'm08@empresa.test', 'chat:c07', 'm09@empresa.test', 'm12@empresa.test',
  ]);
  const merges = (reason: string) => r.merges.filter((f) => f.reason === reason).map((f) => [f.sourceId, f.requestId]);
  assert.deepEqual(merges('duplicate'), [['chat:c01', 'P-0001'], ['chat:c02', 'P-0002'], ['chat:c03', 'P-0003'], ['m11@empresa.test', 'P-0002']]);
  assert.deepEqual(merges('thread'), [['m05@empresa.test', 'P-0004'], ['chat:c06', 'P-0006'], ['m10@empresa.test', 'P-0010']]);
  assert.deepEqual(merges('id_in_subject'), [['m06@empresa.test', 'P-0005']]);
  assert.equal(r.merges.length, 8);

  assert.deepEqual(
    r.possibleDuplicates.map((d) => [d.sourceId, d.requestId, d.candidate]),
    [['m07@empresa.test', 'P-0007', 'P-0001']],
  );
  for (const [id, mid] of [['P-0008', 'm08@empresa.test'], ['P-0009', 'chat:c07'], ['P-0011', 'm12@empresa.test']] as const) {
    assert.deepEqual(r.requests.find((p) => p.id === id)?.messages, [mid], id);
  }

  const withMissing: Record<string, FieldName[]> = {
    'P-0004': ['service_scope', 'term'], 'P-0005': ['counterparty', 'purpose'], 'P-0006': ['type'],
    'P-0009': ['term'], 'P-0010': ['attached_document'], 'P-0011': ['type'],
  };
  const incomplete = r.events.filter((e) => e.action === 'incomplete_request');
  assert.deepEqual(incomplete.map((e) => e.requestId), Object.keys(withMissing));
  for (const e of incomplete) assert.deepEqual(e.detail.fields, withMissing[e.requestId], e.requestId);
  assert.ok(!('notices' in r));   // los pedidos de datos los redacta Notificaciones

  assert.equal(r.referrals.length, 9);
  assert.equal(new Set(r.referrals.map((d) => d.requestId)).size, 9);
  assert.deepEqual(r.requests.filter((p) => p.status === 'incomplete').map((p) => p.id), ['P-0009', 'P-0011']);
  assert.deepEqual(r.requests.find((p) => p.id === 'P-0002')?.requesters, ['martin.ruiz@empresa.test', 'sofia.paz@empresa.test']);
  assert.equal(r.requests.find((p) => p.id === 'P-0006')?.type, 'nda');
  assert.equal(r.requests.find((p) => p.id === 'P-0011')?.type, 'unknown');
});

test('CA-23: evaluación con precisión y recall de duplicados y faltantes = 1, sin diferencias, errores coinciden; dos corridas dan el mismo JSON', async () => {
  const a = await run();
  const ev = a.evaluation;
  assert.deepEqual(ev.requests.differences, []);
  assert.equal(ev.requests.expected, 11);
  assert.equal(ev.requests.obtained, 11);
  assert.equal(ev.duplicates.precision, 1);
  assert.equal(ev.duplicates.recall, 1);
  assert.equal(ev.missingAtEntry.precision, 1);
  assert.equal(ev.missingAtEntry.recall, 1);
  assert.deepEqual(ev.possibleDuplicates, { expected: 1, marked: 1, match: 1 });
  assert.deepEqual(ev.readErrors, { expected: 1, obtained: 1, match: 1 });

  const b = await run();
  assert.equal(JSON.stringify(b), JSON.stringify(a));
});
