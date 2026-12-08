import test from 'node:test';
import assert from 'node:assert/strict';
import { USERS } from '../fake-permissions.ts';
import { assigned, launch, launchWithPermissions, send, request } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const b64 = (t: string): string => Buffer.from(t).toString('base64');
const assigneeOf = async (port: number, id: string): Promise<string> =>
  Object.entries(await assigned(port)).find(([, ids]) => ids.includes(id))?.[0] ?? '';
const notices = async (port: number, u: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await request(port, { path: '/api/notifications', xUser: u })).text) as Record<string, unknown>[];

test('attachments: the document the requester sends can be downloaded only by whoever took the request', async () => {
  const s = await launchWithPermissions();
  try {
    const r = await send(s.port, 'laura', {
      channel: 'email', subject: 'Revisión', body: 'Necesito revisar este contrato.\nContraparte: Delta SA\nPropósito: renovar el servicio',
      attachments: [{ name: 'contrato-delta.txt', mimeType: 'text/plain', base64: b64('contrato ficticio de Delta') }],
    });
    assert.equal(r.status, 200);
    const id = r.json['requestId'] ?? '';
    const who = await assigneeOf(s.port, id);
    assert.notEqual(who, '');
    const detail = JSON.parse((await request(s.port, { path: `/requests/${id}`, xUser: who })).text) as { attachments: { name: string }[] };
    assert.deepEqual(detail.attachments.map((a) => a.name), ['contrato-delta.txt']);
    const ok = await request(s.port, { path: `/api/attachments/${id}/0`, xUser: who });
    assert.equal(ok.status, 200);
    assert.equal(ok.text, 'contrato ficticio de Delta');
    assert.equal(ok.headers['content-type'], 'application/octet-stream');
    assert.match(String(ok.headers['content-disposition']), /^attachment; filename="contrato-delta.txt"/);
    for (const u of [...USERS.map((x) => x.id).filter((x) => x !== who), undefined]) {
      const hidden = await request(s.port, u === undefined ? { path: `/api/attachments/${id}/0` } : { path: `/api/attachments/${id}/0`, xUser: u });
      assert.equal(hidden.text, NOT_FOUND, String(u));
    }
    assert.equal((await request(s.port, { path: `/api/attachments/${id}/1`, xUser: who })).text, NOT_FOUND);
  } finally { await s.close(); }
});

test('attachments: empty gives 400, over 1 MB gives 413, more than 5 or malformed give 400, and nothing is created', async () => {
  const s = await launch();
  try {
    const withIt = (attachments: unknown) => send(s.port, 'laura', { channel: 'chat', body: 'Revisen esto', attachments });
    assert.deepEqual((await withIt([{ name: 'a.txt', base64: '' }])).json, { kind: 'error', error: 'empty_content' });
    assert.equal((await withIt([{ name: 'a.bin', base64: Buffer.alloc(1024 * 1024 + 1).toString('base64') }])).status, 413);
    const one = { name: 'a.txt', base64: b64('x') };
    for (const bad of [[one, one, one, one, one, one], [{ name: 5, base64: b64('x') }], [{ name: 'a', base64: '%%%' }], 'a', [null]]) {
      assert.deepEqual((await withIt(bad)).json, { kind: 'error', error: 'invalid_json' }, JSON.stringify(bad).slice(0, 40));
    }
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'laura' })).text, '[]');
  } finally { await s.close(); }
});

test('attachments: one from a demo file can be downloaded too', async () => {
  const s = await launch();
  try {
    const r = await request(s.port, { method: 'POST', path: '/api/simulator/demo', xUser: 'irene', body: { file: 'email/m03.eml' } });
    assert.equal(r.status, 200);
    const sent = JSON.parse((await request(s.port, { path: '/api/simulator/sent', xUser: 'diego' })).text) as { requestId: string }[];
    const id = sent[0]?.requestId ?? '';
    const who = await assigneeOf(s.port, id);
    const d = await request(s.port, { path: `/api/attachments/${id}/0`, xUser: who });
    assert.equal(d.status, 200);
    assert.ok(d.text.length > 0);
  } finally { await s.close(); }
});

test('mailbox: each person reads the text of their own messages, demo ones included; nobody else does', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'laura', {
      channel: 'email', subject: 'Pedido de NDA', body: 'Necesito un NDA',
      attachments: [{ name: 'borrador.txt', base64: b64('x') }],
    });
    const m = a.json['message'] ?? '';
    const own = await request(s.port, { path: `/api/simulator/sent/${m}`, xUser: 'laura' });
    assert.equal(own.status, 200);
    assert.equal(own.headers['content-type'], 'text/plain; charset=utf-8');
    assert.equal(own.text, 'Asunto: Pedido de NDA\nAdjuntos: borrador.txt\n\nNecesito un NDA');
    for (const u of USERS.map((x) => x.id).filter((x) => x !== 'laura')) {
      assert.equal((await request(s.port, { path: `/api/simulator/sent/${m}`, xUser: u })).text, NOT_FOUND, u);
    }
    assert.equal((await request(s.port, { path: '/api/simulator/sent/m-99', xUser: 'laura' })).text, NOT_FOUND);
    await request(s.port, { method: 'POST', path: '/api/simulator/demo', xUser: 'irene', body: { file: 'chat/c04.json' } });
    const fromDemo = (JSON.parse((await request(s.port, { path: '/api/simulator/sent', xUser: 'martin' })).text) as { message: string }[])[0]?.message ?? '';
    const t = await request(s.port, { path: `/api/simulator/sent/${fromDemo}`, xUser: 'martin' });
    assert.equal(t.text, '\n\nNecesito un NDA, ¿me ayudan?');
  } finally { await s.close(); }
});

test('re-ask: if the reply to a data request completes nothing, Legal asks again in the same thread', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'martin', { channel: 'email', body: 'Hola, necesito ayuda con un contrato nuevo de Rosario' });
    const id = a.json['requestId'] ?? '';
    await send(s.port, 'martin', { channel: 'email', body: 'Es un contrato', repliesTo: a.json['message'] });
    const fromData = (await notices(s.port, 'martin')).filter((n) => n['reason'] === 'missing_data');
    assert.deepEqual(fromData.map((n) => [n['requestId'], n['missing'], n['repeated'] ?? false, n['replied'], n['channel']]), [
      [id, ['type'], false, true, 'email'],
      [id, ['type'], true, false, 'email'],
    ]);
    assert.equal(fromData[1]?.['title'], `${id}: data still missing`);
    assert.match(String(fromData[1]?.['message']), /^We got your reply, but to move forward with P-\d+ we still need:\n- Type:/);
    // A reply that does complete the data does not re-ask.
    await send(s.port, 'martin', { channel: 'email', body: 'Es un NDA', repliesTo: a.json['message'] });
    assert.equal((await notices(s.port, 'martin')).filter((n) => n['repeated'] === true).length, 1);
    // Irene sees the re-ask in the outbox.
    assert.equal((await notices(s.port, 'irene')).filter((n) => n['repeated'] === true).length, 1);
  } finally { await s.close(); }
});
