import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, TRAPS, launch, launchWithPermissions, send, request } from './helpers.ts';

async function status(port: number, id: string, user: string): Promise<unknown> {
  const r = await request(port, { path: `/requests/${id}/status`, xUser: user });
  assert.equal(r.status, 200);
  return JSON.parse(r.text);
}

test('CA-F11: T-INC deja el pedido incompleto con falta contraparte y proposito', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    assert.deepEqual(await status(s.port, a.json['requestId'] ?? '', 'laura'), {
      id: 'P-0001', status: 'incomplete', assignee: null, missing: ['counterparty', 'purpose'],
    });
  } finally { await s.close(); }
});

test('CA-F12: T-RESP en el hilo lo deja en_plantilla, asignado por el despacho a Carla y sin faltantes (el Triage lo recibió)', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    assert.deepEqual(await status(s.port, 'P-0001', 'laura'), { id: 'P-0001', status: 'in_template', assignee: 'carla', missing: [] });
  } finally { await s.close(); }
});

test('CA-F12: un pedido completo entra a su cola al llegar, también por correo', async () => {
  const s = await launchWithPermissions();
  try {
    await send(s.port, 'diego', { channel: 'email', subject: 'NDA Beta SRL', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
    assert.equal(((await status(s.port, 'P-0001', 'diego')) as { status: string }).status, 'in_template');
  } finally { await s.close(); }
});

test('CA-F8: peticiones simultáneas se atienden en serie y cada pedido recibe su ID', async () => {
  const s = await launch();
  try {
    const rs = await Promise.all(['Zeta', 'Alfa', 'Beta', 'Gama'].map((n, i) =>
      send(s.port, i % 2 === 0 ? 'laura' : 'ana', { channel: 'chat', body: `Necesito un NDA con ${n} SA para evaluar ${n}` })));
    const ids = rs.map((r) => r.json['requestId']).sort();
    assert.deepEqual(ids, ['P-0001', 'P-0002', 'P-0003', 'P-0004']);
    assert.deepEqual(rs.map((r) => r.json['message']).sort(), ['m-1', 'm-2', 'm-3', 'm-4']);
  } finally { await s.close(); }
});

test('CA-F31: las trampas del asunto y el cuerpo no salen por ninguna respuesta de /estado ni /mis-pedidos', async () => {
  const s = await launchWithPermissions();
  try {
    await send(s.port, 'laura', { channel: 'email', subject: TRAPS.subject, body: `Necesito un NDA ${TRAPS.body}` });
    const texts = [
      (await request(s.port, { path: '/requests/P-0001/status', xUser: 'laura' })).text,
      (await request(s.port, { path: '/requests/P-0001', xUser: 'laura' })).text,
      (await request(s.port, { path: '/api/my-requests', xUser: 'laura' })).text,
      (await request(s.port, { path: '/api/simulator/sent', xUser: 'laura' })).text,
    ];
    for (const t of texts) assert.doesNotMatch(t, /trampa/);
  } finally { await s.close(); }
});
