import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('#33: app/README.md documenta el servicio app: la consulta de un pedido, variables, líneas fijas y dónde corre recibir', () => {
  const md = read('../../README.md');
  for (const s of [
    '## Servicio app (`src/server/`)', 'inSeries', '### Consulta de un pedido', '`GET /requests/{id}/status`', '/internal/permissions/fields', 'A · autorizada', 'B · no autorizada', 'GET /requests/P-9999/status',
    'httpEventSource', 'EventSource<PermissionsEvent>', 'PORT', '8023', 'PERMISSIONS_URL', 'http://127.0.0.1:8022', 'SERVICES_SECRET',
    'app: invalid PORT', 'app: invalid PERMISSIONS_URL', 'app: missing SERVICES_SECRET', 'app: invalid SERVICES_SECRET', 'app: unexpected error',
    'app listening on http://127.0.0.1:<port>', '127.0.0.1', 'visibleFields', 'roleOn', 'npm run receive', 'un solo escritor',
  ]) assert.ok(md.includes(s), `falta «${s}»`);
  assert.ok(!md.includes('/internal/requests/'), 'app ya no atiende rutas internas');
});

test('#33: el README del Intake y decisiones.md dicen que recibir y app nunca escriben la misma base', () => {
  const intake = read('../../src/intake/README.md');
  for (const s of ['app/src/server/', ':memory:', '--base', 'único escritor']) assert.ok(intake.includes(s), `Intake: falta «${s}»`);
  const decisions = read('../../../docs/decisions.md');
  for (const s of ['**Un solo escritor por base del Intake.**', '**El front es solo interfaz y proxy.**', '**La consulta de un pedido entra por app.**', 'Ya no va embebida en el front', 'app/src/server/']) {
    assert.ok(decisions.includes(s), `decisiones: falta «${s}»`);
  }
});

test('#33: las D3 y D7 de #24 quedan marcadas como reemplazadas', () => {
  const md = read('../../../.humanlayer/tasks/issue-24-front-servidor-local/03-design-discussion-front-servidor-local.md');
  for (const d of ['D3', 'D7']) {
    const line = md.split('\n').find((l) => l.startsWith(`- **${d} ·`));
    assert.ok(line?.includes('*Reemplazada por #33'), `${d} no está marcada`);
  }
});

test('CA-U32: docs/decisiones.md dice quién decide qué, la consulta por lote, por qué app manda las fichas y la tabla de controles al día', () => {
  const md = read('../../../docs/decisions.md');
  for (const s of [
    '**La API de permisos decide qué ve cada uno de cada pedido.**', 'consulta por lote', '/internal/permissions/visible', '/internal/permissions/access',
    '**B3**', '**B2**', '**B1**', 'canAccess',
  ]) assert.ok(md.includes(s), `falta «${s}»`);
  const rows = [
    '| Autorización por pedido en la API | Hecho en la API de permisos |',
    '| 404 indistinguible para no autorizados | Hecho en la API de permisos y en app |',
    '| Ver estado ≠ ver contenido | Hecho en la API de permisos |',
  ];
  const lines = md.split(/\r?\n/);
  for (const f of rows) assert.ok(lines.includes(f), `falta la fila «${f}»`);
  for (const f of rows) assert.ok(!f.endsWith('| A construir |'));
  assert.ok(!lines.some((l) => /^\| (Autorización por pedido en la API|404 indistinguible para no autorizados|Ver estado ≠ ver contenido) \|.*A construir/.test(l)));
});

test('CA-U32: app/README.md documenta el decisor de permisos y ya no dice que app decide las cuatro pantallas', () => {
  const md = read('../../README.md');
  for (const s of ['PermissionsDecider', 'httpDecider', '/internal/permissions/visible', '/internal/permissions/access', 'app: permissions did not decide, denying']) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('Hasta la autorización por lote'));
  assert.ok(!md.includes('el resto de `/api/*` no depende de ella'));
});
