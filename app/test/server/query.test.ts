import test from 'node:test';
import assert from 'node:assert/strict';
import { SUMMARIES } from '../../src/contract/index.ts';
import { visibleFields, userById } from '../fake-permissions.ts';
import type { RequestDetail, RequestSummary, ContentRead, StatusRead } from '../../src/contract/index.ts';
import { queryStatus, queryRequest } from '../../src/server/query.ts';
import type { QueryDeps, VisibleRequest } from '../../src/server/query.ts';

// The request query in app: it reads the summary, asks permissions and builds the response with what permissions allowed.
// Here permissions are the contract rules in memory; each question is recorded.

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

test('status: ana on P-0003 sees the id, status, assignee and missing fields of the summary', async () => {
  assert.deepEqual(await queryStatus('P-0003', 'ana', deps().d), { id: 'P-0003', status: 'in_triage', assignee: null, missing: [] });
});

test('status: roles get exactly their keys; no user, unknown, another employee or a foreign request gives the 404', async () => {
  const table = [
    ['ana', 'P-0003', FOUR], ['carla', 'P-0004', FOUR], ['julia', 'P-0004', FOUR], ['sofia', 'P-0004', FOUR],
    ['beto', 'P-0003', 'not_found'], ['ana', 'P-0004', 'not_found'], [null, 'P-0003', 'not_found'], ['zoe', 'P-0003', 'not_found'],
    ['carla', 'P-9999', 'not_found'],
  ] as const;
  for (const [u, id, expected] of table) assert.deepEqual(keys(await queryStatus(id, u, deps().d)), expected, `${String(u)} ${id}`);
});

test('permissions is always asked, once, also with no user or for a nonexistent request (summary undefined)', async () => {
  const { d, questions } = deps();
  await queryStatus('P-0003', null, d);
  await queryStatus('P-0003', 'beto', d);
  await queryStatus('P-9999', 'beto', d);
  await queryRequest('P-0004', 'carla', d);
  assert.deepEqual(questions.map((p) => [p.user, p.requestId, p.summary?.id]), [[null, 'P-0003', 'P-0003'], ['beto', 'P-0003', 'P-0003'], ['beto', 'P-9999', undefined], ['carla', 'P-0004', 'P-0004']]);
});

test('if permissions allows nothing (or did not answer: the decider gives []), it is the 404 even if the rules would allow it', async () => {
  const { d } = deps({ fields: async () => [] });
  assert.equal(await queryStatus('P-0003', 'ana', d), undefined);
  assert.equal(await queryRequest('P-0004', 'carla', d), undefined);
});

test('the response has only the fields permissions returned', async () => {
  const { d } = deps({ fields: async () => ['status'] });
  assert.deepEqual(await queryStatus('P-0004', 'carla', d), { id: 'P-0004', status: 'in_template' });
});

test('/status never includes content or attachments, not even for the assignee, and does not read the detail', async () => {
  const { d, details } = deps();
  assert.deepEqual(keys(await queryStatus('P-0004', 'carla', d)), FOUR);
  assert.deepEqual(details, []);
});

test('request: exact keys per role, and the 404 for everyone else', async () => {
  const table: readonly [string, string | null, string, string[] | 'not_found'][] = [
    ['assignee', 'carla', 'P-0004', SIX], ['requester', 'laura', 'P-0004', FOUR], ['another Legal person', 'pablo', 'P-0004', FOUR],
    ['another employee', 'beto', 'P-0004', 'not_found'], ['requester of another request', 'martin', 'P-0004', 'not_found'],
    ['admin', 'irene', 'P-0004', 'not_found'], ['unknown', 'nobody', 'P-0004', 'not_found'], ['no X-User', null, 'P-0004', 'not_found'],
    ['nonexistent', 'carla', 'P-9999', 'not_found'],
  ];
  for (const [name, u, id, expected] of table) assert.deepEqual(keys(await queryRequest(id, u, deps().d)), expected, name);
});

test('request: the assignee gets fields, versions and attachments in the order id, status, assignee, missing, content, attachments', async () => {
  const r = await queryRequest('P-0004', 'carla', deps().d);
  assert.ok(r !== undefined);
  assert.deepEqual(Object.keys(r), ['id', 'status', 'assignee', 'missing', 'content', 'attachments']);
  assert.deepEqual(r.content, DETAIL_P_0004.content);
  assert.deepEqual(r.attachments, DETAIL_P_0004.attachments);
});

test('request: the detail is read only for whoever sees content; with no detail for the ID, content and attachments are empty', async () => {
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

test('privacy: a summary or detail with extra keys lets nothing out beyond the response keys', async () => {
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
