import test from 'node:test';
import assert from 'node:assert/strict';
import { DECIDER_NOTICE, httpDecider } from '../../src/contract/index.ts';
import { USERS } from '../fake-permissions.ts';
import { createCircuit } from '../../src/server/circuit.ts';
import { start } from '../../src/server/http.ts';
import {
  MEMORY_DECIDER, T_INC, T_RESP, TRAPS, action, assigned, changeableDecider, basicFlow, json, launch, launchWithPermissions, send, newSecret, request, upload,
} from './helpers.ts';
import type { WithPermissions, Response } from './helpers.ts';
import { launchFakePermissions } from './fake-permissions.ts';
import type { PermissionsMode } from './fake-permissions.ts';

const T_DIEGO = 'Necesito un contrato de arrendamiento';   // otro pedido incompleto, que no se funde con el NDA de laura
const NOT_FOUND = '{"error":"not found"}';
const b64 = (t: string): string => Buffer.from(t).toString('base64');
const IDENTITIES: readonly (string | undefined)[] = [...USERS.map((u) => u.id), undefined];
const LEGAL = ['carla', 'pablo', 'julia', 'tomas'] as const;
const ATTACHMENT_EMAIL = {
  channel: 'email', subject: 'Revisión', body: 'Necesito revisar este contrato.\nContraparte: Delta SA\nPropósito: renovar el servicio',
  attachments: [{ name: 'contrato-delta.txt', mimeType: 'text/plain', base64: b64('contrato ficticio de Delta') }],
};

const from = (port: number, user: string | undefined, path: string): Promise<Response> =>
  request(port, user === undefined ? { path } : { path, xUser: user });
interface Entry { readonly source: string; readonly action: string; readonly requestId?: string; readonly who: { readonly kind: string; readonly id?: string } }
const audit = async (port: number, requestId?: string): Promise<Entry[]> => {
  const r = await from(port, 'irene', requestId === undefined ? '/api/audit' : `/api/audit?requestId=${requestId}`);
  assert.equal(r.status, 200);
  return JSON.parse(r.text) as Entry[];
};
const listings = async (port: number): Promise<number> => (await audit(port)).filter((e) => e.action === 'listing').length;
const accesses = async (port: number, id: string): Promise<string[]> =>
  (await audit(port, id)).filter((e) => e.source === 'permissions').map((e) => e.action);
const assigneeOf = async (port: number, id: string): Promise<string> =>
  Object.entries(await assigned(port)).find(([, ids]) => ids.includes(id))?.[0] ?? '';

// P-0001 de laura completado por carla; P-0002 de laura con adjunto, tomado por una persona de Legales; P-0003 de diego, incompleto.
async function scenario(s: { readonly port: number }): Promise<{ completed: string; withAttachment: string; who: string; incomplete: string }> {
  const completed = await basicFlow(s.port);
  const r = await send(s.port, 'laura', ATTACHMENT_EMAIL);
  assert.equal(r.status, 200);
  const withAttachment = r.json['requestId'] ?? '';
  const who = await assigneeOf(s.port, withAttachment);
  assert.notEqual(who, '');
  const incomplete = (await send(s.port, 'diego', { channel: 'chat', body: T_DIEGO })).json['requestId'] ?? '';
  return { completed, withAttachment, who, incomplete };
}

test('CA-U19 (real): el tablero de cada persona de Legales sale de la API de permisos con las mismas filas que hoy; laura, beto e irene reciben el 404 sin listado; una carga deja un listado', async () => {
  const s = await launchWithPermissions();
  try {
    const e = await scenario(s);
    for (const u of LEGAL) {
      const before = await listings(s.port);
      const r = await from(s.port, u, '/api/legal/board');
      assert.equal(r.status, 200, u);
      const t = json(r) as { incomplete: Record<string, unknown>[]; mine: Record<string, unknown>[] };
      assert.deepEqual(t.incomplete.map((f) => f['id']), [e.incomplete], u);
      for (const f of [...t.incomplete, ...t.mine]) assert.deepEqual(Object.keys(f).sort(), ['assignee', 'id', 'missing', 'status', 'type'], u);
      const mine = t.mine.map((f) => f['id']);
      assert.equal(mine.includes(e.withAttachment), u === e.who, u);
      assert.equal(mine.includes(e.completed), u === 'carla', u);
      assert.ok(t.mine.every((f) => f['assignee'] === u), u);
      assert.equal(await listings(s.port), before + 1, `${u}: un solo listado`);
    }
    for (const u of ['laura', 'beto', 'irene']) {
      const before = await listings(s.port);
      const r = await from(s.port, u, '/api/legal/board');
      assert.equal(r.status, 404, u);
      assert.equal(r.text, NOT_FOUND, u);
      assert.equal(await listings(s.port), before, `${u}: sin listado`);
    }
  } finally { await s.close(); }
  const empty = await launchWithPermissions();
  try {
    const r = await from(empty.port, 'carla', '/api/legal/board');
    assert.equal(r.text, '{"incomplete":[],"mine":[]}');
    assert.equal(await listings(empty.port), 1, 'también con el tablero vacío');
  } finally { await empty.close(); }
});

test('CA-U20 (real): mis pedidos de laura y diego trae solo los suyos ordenados; beto, irene, carla y pablo reciben []; una carga deja un listado', async () => {
  const s = await launchWithPermissions();
  try {
    const e = await scenario(s);
    const before = await listings(s.port);
    assert.deepEqual(json(await from(s.port, 'laura', '/api/my-requests')), [e.completed, e.withAttachment].sort());
    assert.equal(await listings(s.port), before + 1);
    assert.deepEqual(json(await from(s.port, 'diego', '/api/my-requests')), [e.incomplete]);
    assert.equal(await listings(s.port), before + 2);
    for (const u of ['beto', 'irene', 'carla', 'pablo']) {
      assert.equal((await from(s.port, u, '/api/my-requests')).text, '[]', u);
    }
    assert.equal(await listings(s.port), before + 6);
  } finally { await s.close(); }
});

test('CA-U21 (real): el adjunto lo descarga solo quien tomó el pedido; Legales no responsable, solicitante, otro empleado, admin y sin identidad reciben el 404; cada consulta deja su hecho y P-9999 ninguno', async () => {
  const s = await launchWithPermissions();
  try {
    const e = await scenario(s);
    const path = `/api/attachments/${e.withAttachment}/0`;
    const before = (await accesses(s.port, e.withAttachment)).length;
    let expected = 0;
    for (const u of IDENTITIES) {
      const r = await from(s.port, u, path);
      if (u === e.who) {
        assert.equal(r.status, 200);
        assert.equal(r.text, 'contrato ficticio de Delta');
        assert.equal(r.headers['content-type'], 'application/octet-stream');
        assert.match(String(r.headers['content-disposition']), /^attachment; filename="contrato-delta.txt"/);
      } else assert.equal(r.text, NOT_FOUND, String(u));
      if (u !== undefined) expected += 1;
    }
    const after = await accesses(s.port, e.withAttachment);
    assert.equal(after.length - before, expected, 'un hecho por consulta con identidad');
    assert.equal(after.filter((a) => a === 'access_allowed').length, 1);
    assert.equal(await from(s.port, e.who, `/api/attachments/${e.withAttachment}/1`).then((r) => r.text), NOT_FOUND);
    assert.equal((await accesses(s.port, e.withAttachment)).length, after.length + 1, 'el índice inexistente también deja su hecho');
    const all = (await audit(s.port)).length;
    assert.equal((await from(s.port, e.who, '/api/attachments/P-9999/0')).text, NOT_FOUND);
    assert.equal((await audit(s.port)).length, all, 'P-9999 no deja hecho');
  } finally { await s.close(); }
});

test('CA-U22 (real): la entrega la recibe solo laura con el pedido completado; antes de completar, carla, pablo, beto, irene y sin identidad reciben el 404; cada consulta deja su hecho', async () => {
  const s = await launchWithPermissions();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    const id = a.json['requestId'] ?? '';
    const who = await assigneeOf(s.port, id);
    assert.equal((await upload(s.port, who, 'u22-1', id, 'documento final')).status, 200);
    assert.equal((await action(s.port, who, 'u22-2', 'mark_ready', id)).status, 200);
    const path = `/api/deliveries/${id}`;
    assert.equal((await from(s.port, 'laura', path)).text, NOT_FOUND, 'listo para entrega no es entregado');
    assert.deepEqual(await accesses(s.port, id), ['access_denied']);
    assert.equal((await action(s.port, who, 'u22-3', 'complete', id)).status, 200);
    const ok = await from(s.port, 'laura', path);
    assert.equal(ok.status, 200);
    assert.equal(ok.text, 'documento final');
    assert.equal(ok.headers['content-disposition'], `attachment; filename="${id}-v1"`);
    const before = (await accesses(s.port, id)).length;
    let expected = 0;
    for (const u of IDENTITIES.filter((x) => x !== 'laura')) {
      assert.equal((await from(s.port, u, path)).text, NOT_FOUND, String(u));
      if (u !== undefined) expected += 1;
    }
    const events = await accesses(s.port, id);
    assert.equal(events.length - before, expected);
    assert.equal(events.filter((a2) => a2 === 'access_allowed').length, 1, 'solo el de laura');
  } finally { await s.close(); }
});

async function loadData(s: { readonly port: number }): Promise<{ completed: string; withAttachment: string; who: string }> {
  const e = await scenario(s);
  return { completed: e.completed, withAttachment: e.withAttachment, who: e.who };
}
// Las cuatro pantallas con permisos que no decide: vacías o 404.
async function deniedScreens(port: number, d: { completed: string; withAttachment: string; who: string }, msg: string): Promise<void> {
  const t = await from(port, 'carla', '/api/legal/board');
  assert.equal(t.status, 200, msg);
  assert.equal(t.text, '{"incomplete":[],"mine":[]}', msg);
  const m = await from(port, 'laura', '/api/my-requests');
  assert.equal(m.status, 200, msg);
  assert.equal(m.text, '[]', msg);
  assert.equal((await from(port, d.who, `/api/attachments/${d.withAttachment}/0`)).text, NOT_FOUND, msg);
  assert.equal((await from(port, 'laura', `/api/deliveries/${d.completed}`)).text, NOT_FOUND, msg);
}

test('CA-U23 (real): con la API de permisos terminada, tablero y mis pedidos quedan vacíos, adjunto y entrega dan el 404, el resto responde y cada consulta avisa AVISO_DECISOR', async () => {
  const s: WithPermissions = await launchWithPermissions();
  try {
    const d = await loadData(s);
    const before = s.deciderNotices.length;
    await s.cutPermissions();
    await deniedScreens(s.port, d, 'permisos caído');
    assert.equal(s.deciderNotices.length - before, 4, 'un aviso por consulta negada');
    assert.ok(s.deciderNotices.slice(before).every((l) => l === DECIDER_NOTICE));
    assert.equal((await request(s.port, { path: '/api/users' })).status, 200);
    assert.equal((await send(s.port, 'beto', { channel: 'chat', body: T_INC })).status, 200);
    assert.equal(s.deciderNotices.length - before, 4, 'lo que no depende de permisos no pregunta');
  } finally { await s.close(); }
});

test('CA-U24: con una API de permisos fuera de contrato (clave de más, id ajeno, basura, 500), tablero y mis pedidos quedan vacíos y adjunto y entrega dan el 404', async () => {
  const secret = newSecret();
  const c = changeableDecider(MEMORY_DECIDER);
  const s = await launch({ decider: c.decider });
  try {
    const d = await loadData(s);
    assert.equal((await from(s.port, 'carla', '/api/legal/board')).status, 200);
    for (const mode of ['extra_key', 'foreign_id', 'garbage', 'error500'] as const satisfies readonly PermissionsMode[]) {
      const fake = await launchFakePermissions(mode);
      try {
        c.use(httpDecider({ url: fake.url, secret }));
        await deniedScreens(s.port, d, mode);
        assert.equal(fake.received.length, 4, mode);
      } finally { await fake.close(); }
    }
  } finally { await s.close(); }
});

test('CA-U25 (real): el listado del tablero y el de mis pedidos llegan a /api/auditoria con id, origen, en, quien, accion y cantidad, sin IDs de pedido; el filtro por pedido no los trae y métricas no los cuenta', async () => {
  const s = await launchWithPermissions();
  try {
    const id = (await send(s.port, 'laura', { channel: 'chat', body: T_INC })).json['requestId'] ?? '';
    assert.equal((await from(s.port, 'carla', '/api/legal/board')).status, 200);
    assert.equal((await from(s.port, 'laura', '/api/my-requests')).status, 200);
    const all = await audit(s.port);
    const l = all.filter((e) => e.action === 'listing');
    assert.equal(l.length, 2);
    assert.deepEqual(l.map((e) => e.who), [{ kind: 'user', id: 'carla' }, { kind: 'user', id: 'laura' }]);
    for (const e of l) {
      assert.deepEqual(Object.keys(e).sort(), ['action', 'at', 'count', 'id', 'source', 'who']);
      assert.equal(e.source, 'permissions');
      const count = (e as unknown as { count: number }).count;
      assert.ok(Number.isInteger(count) && count >= 0);
      assert.doesNotMatch(JSON.stringify(e), /P-\d{4}|@/);
    }
    assert.ok(!(await audit(s.port, id)).some((e) => e.action === 'listing'));
    const m = json(await from(s.port, 'irene', '/api/metrics')) as Record<string, unknown>;
    assert.deepEqual(Object.keys(m).sort(), [
      'completedByPersonWeek', 'cycleByTrack', 'deniedAccesses', 'detectedDuplicates', 'escalations', 'incompleteAtEntry', 'queueByTrack', 'resolvedByTemplate',
    ]);
    assert.deepEqual(m['deniedAccesses'], { numerator: 0, denominator: 0, percentage: null });
  } finally { await s.close(); }
});

test('CA-U29: iniciar y crearCircuito exigen decisor (typecheck)', () => {
  const never = (): void => {
    // @ts-expect-error falta decisor
    void start({ port: 0, secret: 'x', permissions: { readSince: () => Promise.reject(new Error('x')) } });
    // @ts-expect-error falta decisor
    createCircuit({ demoInbox: '', permissions: { readSince: () => Promise.reject(new Error('x')) } });
  };
  assert.equal(typeof never, 'function');
});

async function sequence(s: { readonly port: number }): Promise<string[]> {
  const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
  await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
  const completed = a.json['requestId'] ?? '';
  const withAttachment = (await send(s.port, 'laura', ATTACHMENT_EMAIL)).json['requestId'] ?? '';
  const incomplete = (await send(s.port, 'diego', { channel: 'chat', body: T_DIEGO })).json['requestId'] ?? '';
  const who = await assigneeOf(s.port, completed);
  await upload(s.port, who, 'eq-1', completed, 'documento final');
  await action(s.port, who, 'eq-2', 'mark_ready', completed);
  await action(s.port, who, 'eq-3', 'complete', completed);
  return [completed, withAttachment, incomplete];
}
async function fingerprint(s: { readonly port: number }, ids: readonly string[]): Promise<string[]> {
  const r: string[] = [];
  for (const u of IDENTITIES) {
    const paths = ['/api/legal/board', '/api/my-requests', ...ids.flatMap((id) => [`/api/attachments/${id}/0`, `/api/deliveries/${id}`])];
    for (const path of paths) {
      const x = await from(s.port, u, path);
      r.push(`${String(u)} ${path} ${x.status} ${x.text}`);
    }
  }
  return r;
}

test('CA-U30 (real): para la misma secuencia, tablero, mis pedidos, adjunto y entrega de las 11 identidades dan lo mismo con la API de permisos real que con las reglas en memoria', async () => {
  const memory = await launch();
  const real = await launchWithPermissions();
  try {
    const idsM = await sequence(memory);
    const idsR = await sequence(real);
    assert.deepEqual(idsR, idsM);
    const a = await fingerprint(memory, idsM);
    const b = await fingerprint(real, idsR);
    assert.equal(a.length, 12 * (2 + 2 * 3));
    assert.deepEqual(b, a);
    assert.ok(a.some((l) => l.includes(' 200 ')), 'hay respuestas 200 que comparar');
  } finally {
    await real.close();
    await memory.close();
  }
});

test('CA-U33: las consultas que manda app llevan solo usuario y fichas de cinco claves, sin textos trampa, nombres ni bytes de adjuntos', async () => {
  const secret = newSecret();
  const c = changeableDecider(MEMORY_DECIDER);
  const s = await launch({ decider: c.decider });
  const fake = await launchFakePermissions('empty');
  try {
    const name = 'attachment-trap-7f3a.txt';
    const bytes = 'bytes-trap-7f3a';
    const r = await send(s.port, 'laura', {
      channel: 'email', subject: TRAPS.subject, body: `${TRAPS.body}\nContraparte: Delta SA\nPropósito: renovar el servicio`,
      attachments: [{ name, mimeType: 'text/plain', base64: b64(bytes) }],
    });
    assert.equal(r.status, 200);
    const id = r.json['requestId'] ?? '';
    c.use(httpDecider({ url: fake.url, secret }));
    for (const u of ['carla', 'pablo', 'julia', 'tomas']) await from(s.port, u, '/api/legal/board');
    await from(s.port, 'laura', '/api/my-requests');
    await from(s.port, 'carla', `/api/attachments/${id}/0`);
    await from(s.port, 'laura', `/api/deliveries/${id}`);
    assert.ok(fake.received.length >= 7);
    assert.ok(fake.url.startsWith('http://127.0.0.1:'));
    let batches = 0; let single = 0;
    for (const body of fake.received) {
      const k = Object.keys(body as object).sort().join();
      const summaries = k === 'summaries,user' ? (body as { summaries: object[] }).summaries : k === 'access,summary,user' ? [(body as { summary: object }).summary] : undefined;
      assert.ok(summaries !== undefined, `forma inesperada: ${k}`);
      if (k === 'summaries,user') batches += 1; else single += 1;
      for (const f of summaries) assert.deepEqual(Object.keys(f).sort(), ['assignee', 'id', 'missing', 'requesters', 'status']);
      const text = JSON.stringify(body);
      for (const forbidden of [TRAPS.subject, TRAPS.body, name, bytes, b64(bytes), 'Delta']) assert.ok(!text.includes(forbidden), forbidden);
    }
    assert.ok(batches >= 5 && single >= 2, `${batches} lotes y ${single} puntuales`);
  } finally {
    await fake.close();
    await s.close();
  }
});
