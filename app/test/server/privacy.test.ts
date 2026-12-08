import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_KEYS } from '../../src/contract/index.ts';
import { USERS } from '../fake-permissions.ts';
import { TRAPS, action, json, launch, launchWithPermissions, send, request, upload } from './helpers.ts';
import type { WithPermissions, Response } from './helpers.ts';

const BASE_BODY = 'Necesito un NDA con Acme SA para evaluar integracion';
const STATUS = ['assignee', 'id', 'missing', 'status'];

interface Walk { readonly user: string; readonly path: string; readonly method: string; readonly r: Response }

function keys(v: unknown, accumulated: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) for (const x of v) keys(x, accumulated);
  else if (typeof v === 'object' && v !== null) {
    for (const [k, x] of Object.entries(v)) { accumulated.add(k); keys(x, accumulated); }
  }
  return accumulated;
}
// Todos los strings del JSON con la clave que los contiene.
function strings(v: unknown, key = '', output: [string, string][] = []): [string, string][] {
  if (typeof v === 'string') output.push([key, v]);
  else if (Array.isArray(v)) for (const x of v) strings(x, key, output);
  else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) strings(x, k, output);
  return output;
}

// Flujo con trampas en asuntos y cuerpos (palabras que el Intake no extrae como campos) y recorrido de todas las rutas como las 11 identidades.
async function prepareAndWalk(s: WithPermissions): Promise<{ id: string; walks: Walk[] }> {
  const port = s.port;
  const a = await send(port, 'laura', { channel: 'email', subject: `${TRAPS.subject} P-0001`, body: `${TRAPS.body}. ${BASE_BODY}` });
  assert.equal(a.status, 200);
  const id = a.json['requestId'] ?? '';
  await send(port, 'ana', { channel: 'chat', body: `${TRAPS.body} Necesito un NDA` });
  await upload(port, 'carla', 'p-2', id, `bytes ${TRAPS.body}`);
  await request(s.port, { path: `/requests/${id}/status`, xUser: 'beto' });
  await request(s.port, { path: `/requests/${id}/status`, xUser: 'laura' });

  const walks: Walk[] = [];
  const paths: [string, string, unknown?][] = [
    ['GET', '/api/users'], ['GET', '/api/simulator/sent'], ['GET', '/api/simulator/demo'], ['GET', '/api/my-requests'],
    ['GET', `/requests/${id}/status`], ['GET', `/requests/${id}`], ['GET', '/requests/P-9999'], ['GET', '/requests/P-9999/status'],
    ['GET', '/api/legal/board'], ['GET', '/api/notifications'], ['GET', '/api/audit'], ['GET', `/api/audit?requestId=${id}`], ['GET', '/api/metrics'],
    ['POST', '/api/simulator/messages', { channel: 'chat', body: `${TRAPS.body} Necesito un NDA` }],
    ['POST', '/api/legal/actions', { commandId: 'rec', type: 'take', requestId: id }],
    ['POST', '/api/legal/versions', { commandId: 'rec-v', requestId: id, contentBase64: Buffer.from(TRAPS.body).toString('base64') }],
  ];
  for (const u of USERS) {
    for (const [method, path, body] of paths) {
      const r = await request(s.port, body === undefined ? { method, path, xUser: u.id } : { method, path, xUser: u.id, body });
      walks.push({ user: u.id, path, method, r });
    }
  }
  return { id, walks };
}

test('CA-F31: ninguna respuesta lleva claves de contenido salvo el detalle de Carla, y ninguna lleva texto trampa', async () => {
  const s = await launchWithPermissions();
  try {
    const { id, walks } = await prepareAndWalk(s);
    assert.equal(walks.length, 11 * 16);
    for (const { user, path, method, r } of walks) {
      const where = `${method} ${path} como ${user}`;
      assert.doesNotMatch(r.text, /trampa/, where);
      if (r.status !== 200 && r.status !== 409) continue;
      const k = keys(JSON.parse(r.text) as unknown);
      const isCarlaDetail = user === 'carla' && path === `/requests/${id}` && method === 'GET';
      for (const c of CONTENT_KEYS) {
        if (isCarlaDetail && (c === 'fields' || c === 'attachments')) assert.ok(k.has(c), `${where}: falta ${c}`);
        else assert.ok(!k.has(c), `${where}: trae ${c}`);
      }
    }
  } finally { await s.close(); }
});

test('CA-F31: claves exactas por ruta y por rol', async () => {
  const s = await launchWithPermissions();
  try {
    const { id, walks } = await prepareAndWalk(s);
    const from = (user: string, path: string, method = 'GET'): Response => {
      const r = walks.find((x) => x.user === user && x.path === path && x.method === method);
      assert.ok(r, `${method} ${path} ${user}`);
      return r.r;
    };
    const ks = (r: Response): string[] => Object.keys(json(r)).sort();
    // Estado: solicitante y Legales ven 4 claves; el resto el 404 único.
    for (const u of ['laura', 'carla', 'pablo', 'julia', 'tomas']) {
      for (const path of [`/requests/${id}/status`, `/requests/${id}`]) {
        if (u === 'carla' && path === `/requests/${id}`) continue;
        assert.equal(from(u, path).status, 200, `${u} ${path}`);
        assert.deepEqual(ks(from(u, path)), STATUS, `${u} ${path}`);
      }
    }
    assert.deepEqual(ks(from('carla', `/requests/${id}/status`)), STATUS);
    assert.deepEqual(ks(from('carla', `/requests/${id}`)), ['assignee', 'attachments', 'content', 'id', 'missing', 'status']);
    const detail = json(from('carla', `/requests/${id}`)) as { content: { fields: Record<string, string>; versions: Record<string, unknown>[] } };
    assert.deepEqual(Object.keys(detail.content).sort(), ['fields', 'versions']);
    assert.deepEqual(detail.content.fields, { counterparty: 'Acme SA', purpose: 'evaluar integracion' });
    assert.deepEqual(Object.keys(detail.content.versions[0] ?? {}).sort(), ['at', 'bytes', 'link', 'requestId', 'sha256', 'uploadedBy', 'version']);
    for (const u of ['beto', 'irene', 'sofia', 'martin', 'diego', 'ana']) {
      for (const path of [`/requests/${id}/status`, `/requests/${id}`]) assert.equal(from(u, path).status, 404, `${u} ${path}`);
    }
    // Listas y filas.
    for (const u of USERS) {
      const users = JSON.parse(from(u.id, '/api/users').text) as Record<string, unknown>[];
      for (const x of users) assert.deepEqual(Object.keys(x).sort(), x['role'] === 'legal' ? ['id', 'name', 'role', 'task'] : ['id', 'name', 'role']);
      const tab = from(u.id, '/api/legal/board');
      if (u.role === 'legal') {
        assert.deepEqual(ks(tab), ['incomplete', 'mine']);
        const t = json(tab) as { incomplete: Record<string, unknown>[]; mine: Record<string, unknown>[] };
        const rows = [...t.incomplete, ...t.mine];
        for (const f of rows) assert.deepEqual(Object.keys(f).sort(), ['assignee', 'id', 'missing', 'status', 'type']);
      } else assert.equal(tab.status, 404, u.id);
      assert.equal(from(u.id, '/api/audit').status, u.role === 'admin' ? 200 : 404, u.id);
      assert.equal(from(u.id, '/api/metrics').status, u.role === 'admin' ? 200 : 404, u.id);
    }
    const mine = (json(from('carla', '/api/legal/board')) as { mine: Record<string, unknown>[] }).mine;
    assert.deepEqual(Object.keys(mine[0] ?? {}).sort(), ['assignee', 'id', 'missing', 'status', 'type']);
    // Auditoría: solo claves de entrada, sin contenido.
    for (const e of JSON.parse(from('irene', '/api/audit').text) as Record<string, unknown>[]) {
      for (const k of Object.keys(e)) assert.ok(['id', 'source', 'at', 'requestId', 'who', 'action', 'from', 'to', 'count'].includes(k), k);
    }
  } finally { await s.close(); }
});

test('CA-F31: los emails solo aparecen como para de los avisos', async () => {
  const s = await launchWithPermissions();
  try {
    const { walks } = await prepareAndWalk(s);
    let notices = 0;
    for (const { user, path, method, r } of walks) {
      if (r.status !== 200) continue;
      const parsed = JSON.parse(r.text) as unknown;
      for (const [k, v] of strings(parsed)) {
        if (!v.includes('@')) continue;
        assert.ok(path === '/api/notifications' && k === 'to', `${method} ${path} como ${user}: ${k}=${v}`);
        notices++;
        assert.match(v, /@empresa\.test$/);
      }
    }
    assert.ok(notices > 0, 'tendría que haber avisos con para');
  } finally { await s.close(); }
});

test('CA-F31: ni siquiera el responsable recibe un texto que no sea un valor de campo extraído', async () => {
  const s = await launchWithPermissions();
  try {
    const { id } = await prepareAndWalk(s);
    const r = await request(s.port, { path: `/requests/${id}`, xUser: 'carla' });
    assert.doesNotMatch(r.text, /trampa|@/);
    const values = strings(JSON.parse(r.text)).map(([, v]) => v);
    assert.ok(values.includes('Acme SA'));
  } finally { await s.close(); }
});
