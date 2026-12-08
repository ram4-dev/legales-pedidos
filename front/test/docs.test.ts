import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `falta la fila «${key}»`);
  return f;
};

const section = (md: string, title: string): string => {
  const i = md.indexOf(`${title}\n`);
  assert.ok(i >= 0, `falta la sección «${title}»`);
  const rest = md.slice(i + title.length);
  const j = rest.indexOf('\n## ');
  return j < 0 ? rest : rest.slice(0, j);
};

test('CA-F37: el README raíz explica cómo levantar y recorrer el flujo, y su estado está al día', () => {
  const md = read('../../README.md');
  assert.ok(!md.includes('El código de las piezas todavía no está'));
  const launch = section(md, '## Cómo levantarlo');
  for (const s of ['cd front && npm start', '127.0.0.1:8024', 'npm ci', 'cd app', 'cd permissions-api', 'playwright install chromium']) {
    assert.ok(launch.includes(s), `«Cómo levantarlo» no tiene «${s}»`);
  }
  const flow = section(md, '## Cómo recorrer el flujo');
  for (const s of ['laura', 'carla', 'pablo', 'beto', 'irene', 'diego', 'julia', 'T-INC', 'T-RESP', 'T-DUP-1', 'T-DUP-2']) {
    assert.ok(flow.includes(s), `«Cómo recorrer el flujo» no tiene «${s}»`);
  }
  const f = row(md, 'Front');
  assert.ok(f.includes('cd front && npm start') && f.includes('front/') && f.includes('proxy'));
  assert.ok(row(md, 'Servicio app').includes('app/src/server/'));
  for (const s of ['127.0.0.1:8023', '127.0.0.1:8022', 'APP_PORT', 'PERMISSIONS_PORT', 'SERVICES_SECRET']) assert.ok(launch.includes(s), `«Cómo levantarlo» no tiene «${s}»`);
  assert.ok(row(md, 'Intake').includes('Hecho: `cd app && npm run demo-intake`'));
  assert.ok(row(md, 'Triage').includes('Mock sin estado en'));
  assert.ok(row(md, 'Gestor de pedidos').includes('En memoria en'));
  assert.ok(row(md, 'Servicio app').includes('GET /requests/{id}'));
  assert.ok(!row(md, 'API de permisos').includes('GET /requests/{id}'));
  const structure = section(md, '## Estructura del repo');
  const frontLine = structure.split(/\r?\n/).find((l) => l.startsWith('front/'));
  assert.ok(frontLine, 'falta front/ en la estructura');
  assert.ok(!frontLine.includes('pendiente'));
});

test('CA-F38: front/README.md documenta comandos, puerto, Playwright, rutas, roles y memoria', () => {
  const md = read('../README.md');
  for (const s of [
    '`npm ci`', '`npm start`', '`npm run typecheck`', '`npm test`', '`npm run test:unit`', '`npm run test:e2e`', 'PORT', '8024',
    '1.64.1', 'npx playwright install chromium', 'X-User', 'GET /requests/{id}', 'admin', 'en memoria',
    '/api/users', '/api/simulator/messages', '/api/legal/board', '/api/audit', '/api/metrics', '#1971c2',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
});

test('CA-F38: docs/decisiones.md documenta al admin y mantiene la tabla de 4 filas', () => {
  const md = read('../../docs/decisions.md');
  assert.ok(md.includes('**Admin de la demo.** Ve la auditoría, las métricas y todos los avisos. Sobre un pedido es otro empleado: 404 y nunca contenido.'));
  assert.ok(md.includes('API de permisos (lectura de estado y, para quien tomó el pedido, de su contenido)'));
  const table = section(md, '## Qué ve cada uno de un pedido').split(/\r?\n/).filter((l) => l.startsWith('|'));
  assert.equal(table.length - 2, 4);
});

test('CA-F39: el perfil rstack suma front/ a preparar, verificar y probar la PR con dos columnas', () => {
  const md = read('../../docs/issue-workflow.md');
  const expected: [string, string[]][] = [
    ['preparar', ['`cd app && npm ci`', '`cd permissions-api && npm ci`', '`cd front && npm ci`', '`cd front && npx playwright install chromium`', '1.64.1']],
    ['verificar', [
      '`cd app && npm run typecheck && npm test`',
      '`cd permissions-api && npm run typecheck && npm test`',
      '`cd front && npm run typecheck && npm test`',
      '`cd app && npm run demo-intake` y el E2E de `front`',
    ]],
    ['probar la PR', [
      '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
      '`(cd permissions-api && npm ci && npm test)`',
      '`(cd front && npm ci && npm test)`',
    ]],
  ];
  for (const [key, blocks] of expected) {
    const f = row(md, key);
    for (const b of blocks) assert.ok(f.includes(b), `falta ${b} en la fila ${key}`);
    assert.equal(f.split('|').length, 4, `la fila ${key} debe tener dos columnas`);
  }
});
