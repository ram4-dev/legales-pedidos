import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('#33: app/README.md documents the app service: querying a request, variables, fixed lines and where receive runs', () => {
  const md = read('../../README.md');
  for (const s of [
    '## App service (`src/server/`)', 'inSeries', '### Querying a request', '`GET /requests/{id}/status`', '/internal/permissions/fields', 'A · authorized', 'B · unauthorized', 'GET /requests/P-9999/status',
    'httpEventSource', 'EventSource<PermissionsEvent>', 'PORT', '8023', 'PERMISSIONS_URL', 'http://127.0.0.1:8022', 'SERVICES_SECRET',
    'app: invalid PORT', 'app: invalid PERMISSIONS_URL', 'app: missing SERVICES_SECRET', 'app: invalid SERVICES_SECRET', 'app: unexpected error',
    'app listening on http://127.0.0.1:<port>', '127.0.0.1', 'visibleFields', 'roleOn', 'npm run receive', 'a single writer',
  ]) assert.ok(md.includes(s), `missing «${s}»`);
  assert.ok(!md.includes('/internal/requests/'), 'app no longer serves internal routes');
});

test('#33: the Intake README and decisions.md say that receive and app never write the same database', () => {
  const intake = read('../../src/intake/README.md');
  for (const s of ['app/src/server/', ':memory:', '--base', 'only writer']) assert.ok(intake.includes(s), `Intake: missing «${s}»`);
  const decisions = read('../../../docs/decisions.md');
  for (const s of ['**A single writer per Intake database.**', '**The front is only interface and proxy.**', '**Querying a request goes through app.**', 'It is no longer embedded in the front', 'app/src/server/']) {
    assert.ok(decisions.includes(s), `decisions: missing «${s}»`);
  }
});

test('#33: D3 and D7 from #24 are marked as replaced', () => {
  const md = read('../../../.humanlayer/tasks/issue-24-front-servidor-local/03-design-discussion-front-servidor-local.md');
  for (const d of ['D3', 'D7']) {
    const line = md.split('\n').find((l) => l.startsWith(`- **${d} ·`));
    assert.ok(line?.includes('*Reemplazada por #33'), `${d} is not marked`);   // the .humanlayer notes stay in Spanish
  }
});

test('CA-U32: docs/decisions.md says who decides what, the batch query, why app sends the summaries and the up-to-date controls table', () => {
  const md = read('../../../docs/decisions.md');
  for (const s of [
    '**The permissions API decides what each person sees of each request.**', 'batch query', '/internal/permissions/visible', '/internal/permissions/access',
    '**B3**', '**B2**', '**B1**', 'canAccess',
  ]) assert.ok(md.includes(s), `missing «${s}»`);
  const rows = [
    '| Per-request authorization in the API | Done in the permissions API |',
    '| Indistinguishable 404 for unauthorized users | Done in the permissions API and in app |',
    '| Seeing status ≠ seeing content | Done in the permissions API |',
  ];
  const lines = md.split(/\r?\n/);
  for (const f of rows) assert.ok(lines.includes(f), `missing row «${f}»`);
  for (const f of rows) assert.ok(!f.endsWith('| To build |'));
  assert.ok(!lines.some((l) => /^\| (Per-request authorization in the API|Indistinguishable 404 for unauthorized users|Seeing status ≠ seeing content) \|.*(To build|To be built)/.test(l)));
});

test('CA-U32: app/README.md documents the permissions decider and no longer says app decides the four screens', () => {
  const md = read('../../README.md');
  for (const s of ['PermissionsDecider', 'httpDecider', '/internal/permissions/visible', '/internal/permissions/access', 'app: permissions did not decide, denying']) {
    assert.ok(md.includes(s), `missing «${s}»`);
  }
  assert.ok(!md.includes('Until batch authorization'));
  assert.ok(!md.includes('the rest of `/api/*` does not depend on it'));
});
