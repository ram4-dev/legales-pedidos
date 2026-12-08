import test from 'node:test';
import assert from 'node:assert/strict';
import { SUMMARIES } from '../../src/contract/index.ts';
import { visibleFields, userById } from '../fake-permissions.ts';
import type { RequestDetail, RequestSummary, ContentRead, StatusRead } from '../../src/contract/index.ts';
import { queryStatus, queryRequest } from '../../src/server/query.ts';
import type { QueryDeps, VisibleRequest } from '../../src/server/query.ts';

// La consulta de un pedido en app: lee la ficha, le pregunta a permisos y arma la respuesta con lo que permisos dejó ver.
// Acá permisos son las reglas del contrato en memoria; cada pregunta queda anotada.

const DETAIL_P_0004: RequestDetail = {
  content: {
    fields: { counterparty: 'Acme SA', service_scope: 'evaluar integracion' },
    versions: [{
      requestId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 17, uploadedBy: 'carla', at: '2026-12-01T09:08:00.000Z', link: 'internal:documents/P-0004/v1',
    }],
  },
  attachments: [{ name: 'draft.docx', mimeType: 'application/msword', bytes: 2048 }],
};
const TRAPS = { text: 'text-trap-9c1d', body: 'body-extra-9c1d', data: 'data-trap-9c1d', content: 'content-trap-7f3a' } as const;

interface Question { readonly user: string | null; readonly requestId: string; readonly summary: RequestSummary | undefined }
function deps(o: { read?: StatusRead; content?: ContentRead; fields?: QueryDeps['decider']['fields'] } = {}): {
  d: QueryDeps; questions: Question[]; details: string[];
} {
  const questions: Question[] = [];
  const details: string[] = [];
  const map = new Map(Object.values(SUMMARIES).map((f) => [f.id, f]));
  const d: QueryDeps = {
    read: o.read ?? { summary: async (id) => map.get(id) },
    content: o.content ?? { detail: async (id) => { details.push(id); return id === 'P-0004' ? DETAIL_P_0004 : undefined; } },
    decider: {
      fields: async (user, requestId, summary) => {
        questions.push({ user, requestId, summary });
        return o.fields !== undefined ? o.fields(user, requestId, summary) : visibleFields(user === null ? undefined : userById(user), summary);
      },
    },
  };
  return { d, questions, details };
}

const FOUR = ['assignee', 'id', 'missing', 'status'];
const SIX = ['assignee', 'attachments', 'content', 'id', 'missing', 'status'];
const keys = (r: object | undefined): string[] | 'not_found' => (r === undefined ? 'not_found' : Object.keys(r).sort());

test('estado: ana sobre P-0003 ve id, estado, responsable y falta de la ficha', async () => {
  assert.deepEqual(await queryStatus('P-0003', 'ana', deps().d), { id: 'P-0003', status: 'in_triage', assignee: null, missing: [] });
});

test('estado: los roles reciben exactamente sus claves; sin usuario, desconocido, otro empleado o pedido ajeno da el 404', async () => {
  const table = [
    ['ana', 'P-0003', FOUR], ['carla', 'P-0004', FOUR], ['julia', 'P-0004', FOUR], ['sofia', 'P-0004', FOUR],
    ['beto', 'P-0003', 'not_found'], ['ana', 'P-0004', 'not_found'], [null, 'P-0003', 'not_found'], ['zoe', 'P-0003', 'not_found'],
    ['carla', 'P-9999', 'not_found'],
  ] as const;
  for (const [u, id, expected] of table) assert.deepEqual(keys(await queryStatus(id, u, deps().d)), expected, `${String(u)} ${id}`);
});

test('a permisos se le pregunta siempre, una vez, también sin usuario o por un pedido que no existe (ficha undefined)', async () => {
  const { d, questions } = deps();
  await queryStatus('P-0003', null, d);
  await queryStatus('P-0003', 'beto', d);
  await queryStatus('P-9999', 'beto', d);
  await queryRequest('P-0004', 'carla', d);
  assert.deepEqual(questions.map((p) => [p.user, p.requestId, p.summary?.id]), [[null, 'P-0003', 'P-0003'], ['beto', 'P-0003', 'P-0003'], ['beto', 'P-9999', undefined], ['carla', 'P-0004', 'P-0004']]);
});

test('si permisos no deja ver nada (o no contestó: el decisor da []), es el 404 aunque las reglas lo permitieran', async () => {
  const { d } = deps({ fields: async () => [] });
  assert.equal(await queryStatus('P-0003', 'ana', d), undefined);
  assert.equal(await queryRequest('P-0004', 'carla', d), undefined);
});

test('la respuesta tiene solo los campos que permisos devolvió', async () => {
  const { d } = deps({ fields: async () => ['status'] });
  assert.deepEqual(await queryStatus('P-0004', 'carla', d), { id: 'P-0004', status: 'in_template' });
});

test('/estado nunca trae contenido ni adjuntos, ni para el responsable, y no lee el detalle', async () => {
  const { d, details } = deps();
  assert.deepEqual(keys(await queryStatus('P-0004', 'carla', d)), FOUR);
  assert.deepEqual(details, []);
});

test('pedido: claves exactas por rol, y el 404 para el resto', async () => {
  const table: readonly [string, string | null, string, string[] | 'not_found'][] = [
    ['assignee', 'carla', 'P-0004', SIX], ['requester', 'laura', 'P-0004', FOUR], ['otra de Legales', 'pablo', 'P-0004', FOUR],
    ['otro empleado', 'beto', 'P-0004', 'not_found'], ['solicitante de otro pedido', 'martin', 'P-0004', 'not_found'],
    ['admin', 'irene', 'P-0004', 'not_found'], ['unknown', 'nobody', 'P-0004', 'not_found'], ['sin X-User', null, 'P-0004', 'not_found'],
    ['nonexistent', 'carla', 'P-9999', 'not_found'],
  ];
  for (const [name, u, id, expected] of table) assert.deepEqual(keys(await queryRequest(id, u, deps().d)), expected, name);
});

test('pedido: el responsable recibe campos, versiones y adjuntos en el orden id, estado, responsable, falta, contenido, adjuntos', async () => {
  const r = await queryRequest('P-0004', 'carla', deps().d);
  assert.ok(r !== undefined);
  assert.deepEqual(Object.keys(r), ['id', 'status', 'assignee', 'missing', 'content', 'attachments']);
  assert.deepEqual(r.content, DETAIL_P_0004.content);
  assert.deepEqual(r.attachments, DETAIL_P_0004.attachments);
});

test('pedido: el detalle se lee solo para quien ve contenido; sin detalle para el ID, contenido y adjuntos vacíos', async () => {
  const { d, details } = deps();
  for (const u of ['laura', 'sofia', 'pablo', 'julia', 'beto', 'irene', 'martin', 'nobody', null]) await queryRequest('P-0004', u, d);
  await queryRequest('P-9999', 'carla', d);
  assert.deepEqual(details, []);
  await queryRequest('P-0004', 'carla', d);
  assert.deepEqual(details, ['P-0004']);
  const without = deps({ content: { detail: async () => undefined } });
  const r = await queryRequest('P-0004', 'carla', without.d);
  assert.deepEqual({ content: r?.content, attachments: r?.attachments }, { content: { fields: {}, versions: [] }, attachments: [] });
});

test('privacidad: una ficha o un detalle con claves extra no deja salir nada fuera de las claves de la respuesta', async () => {
  const trapSummary = { ...SUMMARIES.in_template, content: TRAPS.content, body: TRAPS.body } as unknown as RequestSummary;
  const v = { ...DETAIL_P_0004.content.versions[0], content: TRAPS.content, text: TRAPS.text };
  const trapDetail = {
    content: { fields: { ...DETAIL_P_0004.content.fields, text: TRAPS.text, data: TRAPS.data, term: 7 }, versions: [v], body: TRAPS.body },
    attachments: [{ ...DETAIL_P_0004.attachments[0], data: TRAPS.data }],
    text: TRAPS.text,
  } as unknown as RequestDetail;
  const { d } = deps({ read: { summary: async (id) => (id === 'P-0004' ? trapSummary : undefined) }, content: { detail: async () => trapDetail } });
  const responses: (VisibleRequest | undefined)[] = [];
  for (const u of ['carla', 'laura', 'julia']) {
    responses.push(await queryStatus('P-0004', u, d));
    responses.push(await queryRequest('P-0004', u, d));
  }
  const r = responses[1];
  assert.ok(r?.content !== undefined);
  assert.deepEqual(r.content, DETAIL_P_0004.content);
  assert.deepEqual(Object.keys(r.content.versions[0] ?? {}), ['requestId', 'version', 'sha256', 'bytes', 'uploadedBy', 'at', 'link']);
  assert.deepEqual(r.attachments, DETAIL_P_0004.attachments);
  const text = JSON.stringify(responses);
  for (const t of [...Object.values(TRAPS), '@', '"requesters"', '"body"']) assert.ok(!text.includes(t), t);
});
