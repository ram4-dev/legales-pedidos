import test from 'node:test';
import assert from 'node:assert/strict';
import { USERS } from '../fake-permissions.ts';
import { basicFlow, launch, launchWithPermissions, request } from './helpers.ts';
import type { WithPermissions } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
type Log = Record<string, unknown>;

const read = async (port: number, user: string, path: string): Promise<{ status: number; text: string; body: Log[] }> => {
  const r = await request(port, { path, xUser: user });
  return { status: r.status, text: r.text, body: r.status === 200 ? (JSON.parse(r.text) as Log[]) : [] };
};

// Flujo completo más las dos consultas de CA-F20 y CA-F21 (Laura la ve, Beto no).
async function flowWithQueries(s: WithPermissions): Promise<string> {
  const id = await basicFlow(s.port);
  assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' })).status, 200);
  assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'beto' })).status, 404);
  return id;
}

test('CA-F26: Laura tiene faltan_datos, tomado y completado de su pedido y nada más; con claves exactas y el email solo en para', async () => {
  const s = await launch();
  try {
    const id = await basicFlow(s.port);
    const r = await read(s.port, 'laura', '/api/notifications');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map((n) => n['reason']), ['missing_data', 'taken', 'completed']);
    const keys = r.body.map((n) => Object.keys(n).sort());
    assert.deepEqual(keys[0], ['at', 'channel', 'eventId', 'message', 'missing', 'reason', 'replied', 'requestId', 'status', 'title', 'to']);
    assert.deepEqual(keys[1], ['at', 'channel', 'eventId', 'message', 'reason', 'requestId', 'status', 'title', 'to']);
    assert.deepEqual(keys[2], ['at', 'attachment', 'channel', 'eventId', 'message', 'reason', 'requestId', 'status', 'title', 'to']);
    // «Completado» sale como respuesta en el chat de Laura, con la versión vigente adjunta.
    assert.equal(r.body[2]?.['channel'], 'chat');
    assert.deepEqual(r.body[2]?.['attachment'], { name: `${id}-v1`, bytes: 17, version: 1 });
    assert.equal(r.body[2]?.['message'], `${id} está completo. Va adjunto ${id}-v1.\n\nLegales`);
    // El aviso de datos faltantes es un mensaje que pide cada dato y se responde en el mismo hilo.
    assert.equal(r.body[0]?.['title'], `${id}: faltan datos`);
    assert.match(String(r.body[0]?.['message']), /- Contraparte:\n- Propósito:/);
    assert.match(String(r.body[0]?.['message']), /Respondé este mensaje/);
    // Laura ya respondió en el hilo: el pedido de datos queda respondido.
    assert.equal(r.body[0]?.['replied'], true);
    for (const n of r.body) {
      assert.equal(n['requestId'], id);
      assert.equal(n['to'], 'laura.gomez@empresa.test');
    }
    assert.deepEqual(r.body[0]?.['missing'], ['counterparty', 'purpose']);
    // Sin contenido ni quién tomó el pedido; el único email es el de `para`.
    assert.doesNotMatch(r.text, /Acme|evaluar|carla|responsable|borrador/i);
    assert.equal((r.text.match(/@/g) ?? []).length, 3);
  } finally { await s.close(); }
});

test('CA-F26: Carla, Pablo y Beto no ven avisos ajenos; Irene ve la bandeja completa', async () => {
  const s = await launch();
  try {
    await basicFlow(s.port);
    const laura = await read(s.port, 'laura', '/api/notifications');
    for (const u of USERS.map((x) => x.id).filter((x) => x !== 'laura' && x !== 'irene')) {
      const r = await read(s.port, u, '/api/notifications');
      assert.equal(r.status, 200, u);
      assert.deepEqual(r.body, [], u);
    }
    const irene = await read(s.port, 'irene', '/api/notifications');
    assert.deepEqual(irene.body, laura.body);
  } finally { await s.close(); }
});

test('CA-F26: la bandeja de Irene incluye los avisos de todos los solicitantes, cada uno con su para', async () => {
  const s = await launch();
  try {
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'laura', body: { channel: 'chat', body: 'Necesito un NDA' } });
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'diego', body: { channel: 'chat', body: 'Quiero un NDA para un proveedor nuevo' } });
    const irene = await read(s.port, 'irene', '/api/notifications');
    assert.deepEqual(irene.body.map((n) => n['to']).sort(), ['diego.alvarez@empresa.test', 'laura.gomez@empresa.test']);
    assert.equal((await read(s.port, 'diego', '/api/notifications')).body.length, 1);
  } finally { await s.close(); }
});

test('CA-F26: sin identidad válida los avisos dan el 404 único', async () => {
  const s = await launch();
  try {
    for (const xUser of [undefined, 'Laura', 'nobody']) {
      const r = await request(s.port, xUser === undefined ? { path: '/api/notifications' } : { path: '/api/notifications', xUser });
      assert.equal(r.status, 404);
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('CA-F27: auditoría y métricas dan el 404 único a las 10 identidades que no son admin', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await flowWithQueries(s);
    const others = USERS.filter((u) => u.role !== 'admin');
    assert.equal(others.length, 10);
    for (const u of others) {
      for (const path of ['/api/audit', `/api/audit?requestId=${id}`, '/api/metrics']) {
        const r = await request(s.port, { path, xUser: u.id });
        assert.equal(r.status, 404, `${u.id} ${path}`);
        assert.equal(r.text, NOT_FOUND);
      }
    }
    for (const path of ['/api/audit', '/api/metrics']) assert.equal((await request(s.port, { path })).status, 404);
  } finally { await s.close(); }
});

test('CA-F28: la auditoría filtrada contiene la subsecuencia del flujo en orden, sin contenido', async () => {
  const s = await launchWithPermissions();
  try {
    const id = await flowWithQueries(s);
    const r = await read(s.port, 'irene', `/api/audit?requestId=${id}`);
    assert.equal(r.status, 200);
    const who = (e: Log): string => {
      const q = e['who'] as { kind: string; id?: string };
      return q.kind === 'user' ? (q.id ?? '') : '';
    };
    const expected: [string, string, string][] = [
      ['intake', 'request_created', ''], ['intake', 'incomplete_request', ''], ['intake', 'message_associated', ''],
      ['intake', 'data_completed', ''], ['intake', 'referred_to_triage', ''],
      ['manager', 'entered', ''], ['manager', 'track_assigned', ''], ['manager', 'taken', 'carla'],
      ['manager', 'version_uploaded', 'carla'], ['manager', 'ready', 'carla'], ['manager', 'completed', 'carla'],
      ['permissions', 'access_allowed', 'laura'], ['permissions', 'access_denied', 'beto'],
    ];
    let i = 0;
    for (const e of r.body) {
      const [source, action, q] = expected[i] ?? [];
      if (e['source'] === source && e['action'] === action && (q === '' || who(e) === q)) i++;
    }
    assert.equal(i, expected.length, `subsecuencia incompleta: ${r.body.map((e) => `${String(e['source'])}:${String(e['action'])}`).join(' ')}`);
    for (const e of r.body) {
      assert.equal(e['requestId'], id);
      for (const k of Object.keys(e)) assert.ok(['id', 'source', 'at', 'requestId', 'who', 'action', 'from', 'to'].includes(k), k);
    }
    assert.doesNotMatch(r.text, /Acme|evaluar|borrador|@/);
    const all = await read(s.port, 'irene', '/api/audit');
    assert.ok(all.body.length >= r.body.length);
    assert.equal((await read(s.port, 'irene', '/api/audit?requestId=P-9999')).body.length, 0);
  } finally { await s.close(); }
});

test('CA-F28: las métricas reflejan el flujo', async () => {
  const s = await launchWithPermissions();
  try {
    await flowWithQueries(s);
    const r = await request(s.port, { path: '/api/metrics', xUser: 'irene' });
    assert.equal(r.status, 200);
    const m = JSON.parse(r.text) as {
      completedByPersonWeek: { user: string; completed: number }[];
      incompleteAtEntry: { numerator: number }; deniedAccesses: { numerator: number };
    };
    assert.ok((m.completedByPersonWeek.find((x) => x.user === 'carla')?.completed ?? 0) >= 1);
    assert.ok(m.incompleteAtEntry.numerator >= 1);
    assert.ok(m.deniedAccesses.numerator >= 1);
    assert.deepEqual(Object.keys(m).sort(), ['completedByPersonWeek', 'cycleByTrack', 'deniedAccesses', 'detectedDuplicates', 'escalations', 'incompleteAtEntry', 'queueByTrack', 'resolvedByTemplate']);
  } finally { await s.close(); }
});

test('CA-F28: otro método en auditoría, métricas y avisos da el 404 único', async () => {
  const s = await launchWithPermissions();
  try {
    for (const path of ['/api/audit', '/api/metrics', '/api/notifications']) {
      const r = await request(s.port, { method: 'POST', path, xUser: 'irene', body: {} });
      assert.equal(r.status, 404, path);
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('CA-F26: un pedido de datos sigue pendiente hasta que el solicitante responde lo que falta', async () => {
  const s = await launch();
  try {
    const r1 = await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'sofia', body: { channel: 'chat', body: 'Hola, necesito ayuda con un contrato' } });
    const { requestId, message } = JSON.parse(r1.text) as { requestId: string; message: string };
    const before = await read(s.port, 'sofia', '/api/notifications');
    assert.deepEqual(before.body.map((n) => [n['requestId'], n['missing'], n['replied']]), [[requestId, ['type'], false]]);
    // Responde solo el tipo: el primer pedido queda respondido y llega otro con lo que falta del NDA.
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'sofia', body: { channel: 'chat', body: 'Es un NDA', repliesTo: message } });
    const middle = await read(s.port, 'sofia', '/api/notifications');
    assert.deepEqual(middle.body.map((n) => [n['missing'], n['replied']]), [[['type'], true], [['counterparty', 'purpose'], false]]);
    await request(s.port, { method: 'POST', path: '/api/simulator/messages', xUser: 'sofia', body: { channel: 'chat', body: 'Contraparte: Beta SRL\nPropósito: evaluar una alianza', repliesTo: message } });
    const end = await read(s.port, 'sofia', '/api/notifications');
    assert.ok(end.body.filter((n) => n['reason'] === 'missing_data').every((n) => n['replied'] === true));
  } finally { await s.close(); }
});
