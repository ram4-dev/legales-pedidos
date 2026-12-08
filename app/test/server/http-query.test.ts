import test from 'node:test';
import assert from 'node:assert/strict';
import { start, UNEXPECTED_NOTICE } from '../../src/server/http.ts';
import type { PermissionsDecider, EventSource, PermissionsEvent } from '../../src/contract/index.ts';
import { DOWN_DECIDER, MEMORY_DECIDER, T_INC, T_RESP, launch, send, request, fixedClock } from './helpers.ts';
import type { Response } from './helpers.ts';
import { DIRECTORY } from '../fake-permissions.ts';

// GET /pedidos/{id}/estado y GET /pedidos/{id} los atiende app: el 404 es uno solo, sea que el pedido no exista,
// que el usuario no lo pueda ver o que permisos no conteste.
const NOT_FOUND = '{"error":"not found"}';
const noDate = (r: Response): Record<string, unknown> => { const { date: _, ...rest } = r.headers; return rest; };
function equalTo404(r: Response, ref: Response, msg: string): void {
  assert.equal(r.status, 404, msg);
  assert.equal(r.text, NOT_FOUND, msg);
  assert.deepEqual(noDate(r), noDate(ref), msg);
}
async function withRequest(port: number): Promise<string> {
  const a = await send(port, 'laura', { channel: 'chat', body: T_INC });
  await send(port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
  return a.json['requestId'] ?? '';
}

test('la solicitante ve el estado de su pedido; otro empleado, sin X-User, desconocido, dos X-User o un pedido que no existe reciben el mismo 404', async () => {
  const s = await launch();
  try {
    const id = await withRequest(s.port);
    const laura = await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' });
    assert.equal(laura.status, 200);
    assert.deepEqual(JSON.parse(laura.text), { id, status: 'in_template', assignee: 'carla', missing: [] });
    assert.equal(laura.headers['content-type'], 'application/json; charset=utf-8');
    assert.equal(laura.headers['cache-control'], 'no-store');
    const ref = await request(s.port, { path: '/requests/P-9999/status', xUser: 'beto' });
    for (const [name, p] of [
      ['beto', { xUser: 'beto' }], ['sin X-User', {}], ['zoe', { xUser: 'zoe' }], ['Laura', { xUser: 'Laura' }], ['dos X-User', { xUser: ['laura', 'beto'] }],
    ] as const) {
      equalTo404(await request(s.port, { path: `/requests/${id}/status`, ...p }), ref, `estado ${name}`);
      equalTo404(await request(s.port, { path: `/requests/${id}`, ...p }), ref, `pedido ${name}`);
    }
  } finally { await s.close(); }
});

test('IDs mal formados, otras rutas bajo /pedidos y otros métodos dan el 404 sin preguntarle a permisos', async () => {
  const questions: string[] = [];
  const decider: PermissionsDecider = { ...MEMORY_DECIDER, fields: async (u, id, f) => { questions.push(id); return MEMORY_DECIDER.fields(u, id, f); } };
  const s = await launch({ decider });
  try {
    const id = await withRequest(s.port);
    const ref = await request(s.port, { path: '/requests/P-9999/status', xUser: 'laura' });
    questions.length = 0;
    const cases: [string, Parameters<typeof request>[1]][] = [
      ['id corto', { path: '/requests/P-1/status', xUser: 'laura' }], ['lowercase', { path: `/requests/${id.toLowerCase()}`, xUser: 'laura' }],
      ['barra final', { path: `/requests/${id}/`, xUser: 'laura' }], ['otra subruta', { path: `/requests/${id}/content`, xUser: 'laura' }],
      ['sin id', { path: '/requests/', xUser: 'laura' }], ['POST', { method: 'POST', path: `/requests/${id}/status`, xUser: 'laura', body: {} }],
      ['DELETE', { method: 'DELETE', path: `/requests/${id}`, xUser: 'laura' }], ['encoded', { path: `/requests/${encodeURIComponent(id)}%2Festado`, xUser: 'laura' }],
    ];
    for (const [name, p] of cases) equalTo404(await request(s.port, p), ref, name);
    assert.deepEqual(questions, []);
    const head = await request(s.port, { method: 'HEAD', path: `/requests/${id}/status`, xUser: 'laura' });
    assert.deepEqual([head.status, head.text], [404, '']);
  } finally { await s.close(); }
});

test('X-Rol, ?rol= y ?campos= no cambian la respuesta, y la respuesta no trae rol, campos ni solicitantes', async () => {
  const s = await launch();
  try {
    const id = await withRequest(s.port);
    const base = await request(s.port, { path: `/requests/${id}`, xUser: 'laura' });
    const hints = await request(s.port, { path: `/requests/${id}?role=legal_assignee&fields=content`, xUser: 'laura', headers: { 'x-role': 'legal_assignee' } });
    assert.equal(hints.text, base.text);
    for (const key of ['role', 'fields', 'content', 'attachments', 'requesters']) assert.ok(!(key in (JSON.parse(base.text) as object)), key);
    equalTo404(await request(s.port, { path: `/requests/${id}`, xUser: 'beto', headers: { 'x-role': 'legal_assignee' } }), await request(s.port, { path: '/requests/P-9999', xUser: 'beto' }), 'beto con X-Rol');
  } finally { await s.close(); }
});

test('con permisos caído el 404 único; si el decisor rechaza, el mismo 404 (nunca un 500) con una línea fija, y la consulta siguiente responde', async () => {
  const down = await launch({ decider: DOWN_DECIDER });
  try {
    const id = await withRequest(down.port);
    equalTo404(await request(down.port, { path: `/requests/${id}/status`, xUser: 'laura' }), await request(down.port, { path: '/requests/P-9999/status', xUser: 'laura' }), 'down');
  } finally { await down.close(); }

  const notices: string[] = [];
  let breakIt = true;
  const decider: PermissionsDecider = { ...MEMORY_DECIDER, fields: async (u, id, f) => { if (breakIt) throw new Error('trap-9c1d'); return MEMORY_DECIDER.fields(u, id, f); } };
  const noPermissions: EventSource<PermissionsEvent> = { readSince: () => Promise.reject(new Error('sin permisos')) };
  const s = await start({ people: DIRECTORY, port: 0, clock: fixedClock(), notify: (l) => { notices.push(l); }, permissions: noPermissions, decider });
  try {
    const id = await withRequest(s.port);
    const r = await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' });
    assert.deepEqual([r.status, r.text], [404, NOT_FOUND]);
    assert.deepEqual(notices, [UNEXPECTED_NOTICE]);
    breakIt = false;
    assert.equal((await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' })).status, 200);
  } finally { await s.close(); }
});
