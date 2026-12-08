import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `falta la fila «${key}»`);
  return f;
};

test('CA-P2: el perfil suma permissions-api a preparar, verificar y probar la PR sin cambiar los comandos de app', () => {
  const md = read('../../docs/issue-workflow.md');
  const expected: [string, string[]][] = [
    ['preparar', ['`cd app && npm ci`', '`cd permissions-api && npm ci`']],
    [
      'verificar',
      [
        '`cd app && npm run typecheck && npm test`',
        '`cd permissions-api && npm run typecheck && npm test`',
      ],
    ],
    [
      'probar la PR',
      [
        '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
        '`(cd permissions-api && npm ci && npm test)`',
      ],
    ],
  ];
  for (const [key, blocks] of expected) {
    const f = row(md, key);
    for (const b of blocks) assert.ok(f.includes(b), `falta ${b} en la fila ${key}`);
    assert.equal(f.split('|').length, 4, `la fila ${key} debe tener dos columnas`);
  }
});

test('CA-P3: el README de permissions-api documenta comandos, PORT, las reglas por rol, la auditoría y que escucha solo en 127.0.0.1', () => {
  const md = read('../README.md');
  for (const s of [
    '`npm ci`', '`npm run typecheck`', '`npm test`', '`npm start`', 'PORT', '8022', 'X-User', 'visibleFields',
    'EventSource<PermissionsEvent>', 'readSince', 'invalid_cursor', '127.0.0.1', 'Se niega por defecto', 'solo en memoria',
    'No tiene rutas públicas', '../app/README.md#consulta-de-un-pedido',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  for (const [role, example] of [['requester', '`ana` en `P-0003`'], ['legal_assignee', '`carla` en `P-0004`'], ['legal_other', '`julia` en `P-0004`']]) {
    assert.ok(md.includes(`| ${role} | ${example} |`), `falta la fila de ${role} en la tabla de campos por rol`);
  }
  assert.ok(md.includes('| other_employee (también el admin) | `beto` en `P-0003` | ninguno |'));
  for (const old of ['http://127.0.0.1:8022/requests/', 'APP_URL', '/internal/requests/', '## Pendiente']) assert.ok(!md.includes(old), `sobra «${old}»`);
});

test('CA-H23: el README de permissions-api explica cómo levantarla, la firma, las rutas internas y los avisos', () => {
  const md = read('../README.md');
  for (const s of [
    '## Levantarla',
    'SERVICES_SECRET=<secreto> npm start',
    'x-service-signature',
    't=<unix s>,f=<hex>',
    'HMAC-SHA-256',
    'v1\\n<MÉTODO>\\n<ruta con query>\\n<t>',
    '60 s',
    'nunca viaja',
    '/internal/permissions/events?since=<cursor>',
    '/internal/permissions/fields',
    '"summary":null',
    'httpEventSource',
    'httpDecider',
    'permissions-api: invalid PORT',
    'permissions-api: missing SERVICES_SECRET',
    'permissions-api: invalid SERVICES_SECRET',
    'no necesita la dirección de app',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('usa los usuarios y las fichas ficticios del contrato'));
  assert.ok(!md.includes('endpoint de auditoría'));
  assert.ok(!md.includes('x-secret-service'));
  assert.ok(!md.includes('permissions-api: app no responde'));
});

test('CA-P3: el README raíz marca la API de permisos como hecha con su comando', () => {
  const md = read('../../README.md');
  const f = row(md, 'API de permisos');
  assert.ok(f.includes('cd permissions-api && npm start'));
  assert.ok(!f.includes('pendiente'));
});

test('CA-U32: el README de permissions-api documenta las consultas internas con ejemplos, el tope, la firma v2 y el hecho listado', () => {
  const md = read('../README.md');
  for (const s of [
    '## Consultas internas de app', 'POST /internal/permissions/visible', 'POST /internal/permissions/access',
    '{"kind":"ok","visible":[', '{"kind":"allowed"}', '{"kind":"denied"}', '1 MiB',
    'v2\\n<MÉTODO>\\n<ruta>\\n<t>\\n<sha256 del cuerpo>', '`listing`', 'permissions-api: internal query outside the contract',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  const outside = md.split('## Fuera de la v1')[1] ?? '';
  assert.ok(outside.length > 0 && !outside.includes('consultas por lote'));
});
