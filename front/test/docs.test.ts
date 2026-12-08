import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

const seccion = (md: string, titulo: string): string => {
  const i = md.indexOf(`${titulo}\n`);
  assert.ok(i >= 0, `falta la sección «${titulo}»`);
  const resto = md.slice(i + titulo.length);
  const j = resto.indexOf('\n## ');
  return j < 0 ? resto : resto.slice(0, j);
};

test('CA-F37: el README raíz explica cómo levantar y recorrer el flujo, y su estado está al día', () => {
  const md = leer('../../README.md');
  assert.ok(!md.includes('El código de las piezas todavía no está'));
  const levantar = seccion(md, '## Cómo levantarlo');
  for (const s of ['cd front && npm start', '127.0.0.1:8024', 'npm ci', 'cd app', 'cd api-permisos', 'playwright install chromium']) {
    assert.ok(levantar.includes(s), `«Cómo levantarlo» no tiene «${s}»`);
  }
  const flujo = seccion(md, '## Cómo recorrer el flujo');
  for (const s of ['laura', 'carla', 'pablo', 'beto', 'irene', 'diego', 'julia', 'T-INC', 'T-RESP', 'T-DUP-1', 'T-DUP-2']) {
    assert.ok(flujo.includes(s), `«Cómo recorrer el flujo» no tiene «${s}»`);
  }
  const f = fila(md, 'Front');
  assert.ok(f.includes('cd front && npm start') && f.includes('front/') && f.includes('proxy'));
  assert.ok(fila(md, 'Servicio app').includes('app/src/servidor/'));
  for (const s of ['127.0.0.1:8023', '127.0.0.1:8022', 'PUERTO_APP', 'PUERTO_PERMISOS', 'SECRETO_SERVICIOS']) assert.ok(levantar.includes(s), `«Cómo levantarlo» no tiene «${s}»`);
  assert.ok(fila(md, 'Intake').includes('Hecho: `cd app && npm run demo-intake`'));
  assert.ok(fila(md, 'Triage').includes('Mock sin estado en'));
  assert.ok(fila(md, 'Gestor de pedidos').includes('En memoria en'));
  assert.ok(fila(md, 'Servicio app').includes('GET /pedidos/{id}'));
  assert.ok(!fila(md, 'API de permisos').includes('GET /pedidos/{id}'));
  const estructura = seccion(md, '## Estructura del repo');
  const lineaFront = estructura.split(/\r?\n/).find((l) => l.startsWith('front/'));
  assert.ok(lineaFront, 'falta front/ en la estructura');
  assert.ok(!lineaFront.includes('pendiente'));
});

test('CA-F38: front/README.md documenta comandos, puerto, Playwright, rutas, roles y memoria', () => {
  const md = leer('../README.md');
  for (const s of [
    '`npm ci`', '`npm start`', '`npm run typecheck`', '`npm test`', '`npm run test:unit`', '`npm run test:e2e`', 'PUERTO', '8024',
    '1.64.1', 'npx playwright install chromium', 'X-User', 'GET /pedidos/{id}', 'admin', 'en memoria',
    '/api/usuarios', '/api/simulador/mensajes', '/api/legales/tablero', '/api/auditoria', '/api/metricas', '#1971c2',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
});

test('CA-F38: docs/decisiones.md documenta al admin y mantiene la tabla de 4 filas', () => {
  const md = leer('../../docs/decisiones.md');
  assert.ok(md.includes('**Admin de la demo.** Ve la auditoría, las métricas y todos los avisos. Sobre un pedido es otro empleado: 404 y nunca contenido.'));
  assert.ok(md.includes('API de permisos (lectura de estado y, para quien tomó el pedido, de su contenido)'));
  const tabla = seccion(md, '## Qué ve cada uno de un pedido').split(/\r?\n/).filter((l) => l.startsWith('|'));
  assert.equal(tabla.length - 2, 4);
});

test('CA-F39: el perfil rstack suma front/ a preparar, verificar y probar la PR con dos columnas', () => {
  const md = leer('../../docs/issue-workflow.md');
  const esperado: [string, string[]][] = [
    ['preparar', ['`cd app && npm ci`', '`cd api-permisos && npm ci`', '`cd front && npm ci`', '`cd front && npx playwright install chromium`', '1.64.1']],
    ['verificar', [
      '`cd app && npm run typecheck && npm test`',
      '`cd api-permisos && npm run typecheck && npm test`',
      '`cd front && npm run typecheck && npm test`',
      '`cd app && npm run demo-intake` y el E2E de `front`',
    ]],
    ['probar la PR', [
      '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
      '`(cd api-permisos && npm ci && npm test)`',
      '`(cd front && npm ci && npm test)`',
    ]],
  ];
  for (const [clave, bloques] of esperado) {
    const f = fila(md, clave);
    for (const b of bloques) assert.ok(f.includes(b), `falta ${b} en la fila ${clave}`);
    assert.equal(f.split('|').length, 4, `la fila ${clave} debe tener dos columnas`);
  }
});
