import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, inBoard, json, launch, launchWithPermissions, send, request, board } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const T_DUP_1 = { channel: 'email', subject: 'NDA Beta SRL', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' };
const T_DUP_2 = { channel: 'chat', body: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' };

const myRequests = async (port: number, u: string): Promise<string[]> => JSON.parse((await request(port, { path: '/api/my-requests', xUser: u })).text) as string[];
async function audit(port: number, requestId?: string): Promise<{ action: string; source: string }[]> {
  const path = requestId === undefined ? '/api/audit' : `/api/audit?requestId=${requestId}`;
  return JSON.parse((await request(port, { path, xUser: 'irene' })).text) as { action: string; source: string }[];
}

test('CA-F30: (a) Beto menciona el ID de Laura en un texto: pedido nuevo de Beto, Laura intacta y 404 para Beto sobre el de Laura', async () => {
  const s = await launchWithPermissions();
  try {
    const laura = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const id = laura.json['requestId'] ?? '';
    const beto = await send(s.port, 'beto', { channel: 'chat', body: `Consulta sobre ${id}, como va?` });
    assert.equal(beto.status, 200);
    assert.notEqual(beto.json['requestId'], id);
    assert.deepEqual(await myRequests(s.port, 'beto'), [beto.json['requestId']]);
    assert.deepEqual(await myRequests(s.port, 'laura'), [id]);
    assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'beto' })).status, 404);
    assert.equal((await request(s.port, { path: `/requests/${id}`, xUser: 'beto' })).status, 404);
    assert.ok(!(await audit(s.port, id)).some((e) => e.action === 'requester_added' || e.action === 'message_associated'));
  } finally { await s.close(); }
});

test('CA-F30: (b) respondeA ajeno e inexistente: 404 idéntico, nada se procesa y los solicitantes no cambian', async () => {
  const s = await launchWithPermissions();
  try {
    const laura = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    const before = await audit(s.port);
    const foreign = await send(s.port, 'beto', { channel: 'chat', body: T_RESP, repliesTo: laura.json['message'] });
    const nonexistent = await send(s.port, 'beto', { channel: 'chat', body: T_RESP, repliesTo: 'm-77' });
    assert.equal(foreign.status, 404);
    assert.equal(foreign.text, NOT_FOUND);
    assert.equal(nonexistent.status, 404);
    assert.equal(nonexistent.text, foreign.text);
    assert.deepEqual(foreign.headers['content-length'], nonexistent.headers['content-length']);
    assert.deepEqual(await audit(s.port), before);
    assert.deepEqual(await myRequests(s.port, 'beto'), []);
    // Laura no recibió datos de Beto: su pedido sigue incompleto.
    assert.equal(json(await request(s.port, { path: `/requests/${laura.json['requestId']}/status`, xUser: 'laura' }))['status'], 'incomplete');
  } finally { await s.close(); }
});

test('CA-F30: (c) Ana con T-DUP-1 después de Diego queda de segunda solicitante y ve 4 claves; Sofía recibe 404', async () => {
  const s = await launchWithPermissions();
  try {
    const diego = await send(s.port, 'diego', T_DUP_1);
    const ana = await send(s.port, 'ana', T_DUP_1);
    const id = diego.json['requestId'] ?? '';
    assert.equal(ana.json['requestId'], id);
    for (const path of [`/requests/${id}/status`, `/requests/${id}`]) {
      const r = await request(s.port, { path, xUser: 'ana' });
      assert.equal(r.status, 200, path);
      assert.deepEqual(Object.keys(json(r)).sort(), ['assignee', 'id', 'missing', 'status']);
      assert.doesNotMatch(r.text, /Beta/);
      assert.equal((await request(s.port, { path, xUser: 'sofia' })).status, 404, path);
    }
    assert.deepEqual(await myRequests(s.port, 'diego'), [id]);
    assert.deepEqual(await myRequests(s.port, 'ana'), [id]);
    assert.deepEqual(await myRequests(s.port, 'sofia'), []);
    assert.ok((await audit(s.port, id)).some((e) => e.action === 'requester_added'));
  } finally { await s.close(); }
});

test('CA-F29: (d) Diego con T-DUP-1 y T-DUP-2 tiene un solo ID, una fila, una sola vez en el tablero y mensaje_asociado', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await send(s.port, 'diego', T_DUP_1);
    const b = await send(s.port, 'diego', T_DUP_2);
    assert.equal(a.json['requestId'], b.json['requestId']);
    assert.notEqual(a.json['message'], b.json['message']);
    assert.deepEqual(await myRequests(s.port, 'diego'), [a.json['requestId']]);
    assert.equal(await inBoard(s.port), 1);
    assert.ok((await audit(s.port, a.json['requestId'])).some((e) => e.action === 'message_associated'));
  } finally { await s.close(); }
});

const notices = async (port: number, u: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await request(port, { path: '/api/notifications', xUser: u })).text) as Record<string, unknown>[];

test('duplicado: Diego repite su pedido por chat y recibe «ya lo teníamos» con el ID, por ese mismo chat', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'diego', T_DUP_1);
    await send(s.port, 'diego', T_DUP_2);
    const id = a.json['requestId'] ?? '';
    const dup = (await notices(s.port, 'diego')).filter((n) => n['reason'] === 'duplicate');
    assert.equal(dup.length, 1);
    assert.deepEqual(Object.keys(dup[0] ?? {}).sort(), ['at', 'channel', 'eventId', 'message', 'reason', 'requestId', 'title', 'to']);
    assert.equal(dup[0]?.['requestId'], id);
    assert.equal(dup[0]?.['channel'], 'chat');
    assert.equal(dup[0]?.['title'], `${id}: ya lo teníamos`);
    assert.match(String(dup[0]?.['message']), new RegExp(`Ya teníamos este pedido como ${id}\\.`));
    assert.doesNotMatch(String(dup[0]?.['message']), /Beta/);
  } finally { await s.close(); }
});

test('duplicado: Ana pide lo mismo que Diego y se entera de que ya existe; Diego y Sofía no reciben ese aviso', async () => {
  const s = await launch();
  try {
    const d = await send(s.port, 'diego', T_DUP_1);
    await send(s.port, 'ana', T_DUP_1);
    const id = d.json['requestId'] ?? '';
    const fromAna = (await notices(s.port, 'ana')).filter((n) => n['reason'] === 'duplicate');
    assert.deepEqual(fromAna.map((n) => [n['requestId'], n['to'], n['channel']]), [[id, 'ana.torres@empresa.test', 'email']]);
    assert.equal((await notices(s.port, 'diego')).filter((n) => n['reason'] === 'duplicate').length, 0);
    assert.deepEqual(await notices(s.port, 'sofia'), []);
  } finally { await s.close(); }
});

test('duplicado: responder en el hilo no es un duplicado y no lo avisa', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    assert.equal((await notices(s.port, 'laura')).filter((n) => n['reason'] === 'duplicate').length, 0);
  } finally { await s.close(); }
});
