import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-P2: el perfil conserva los bloques de intake y app y suma el de api-permisos', () => {
  const md = leer('../../docs/issue-workflow.md');
  const esperado: [string, string[]][] = [
    ['preparar', ['`cd intake && npm ci && cd ../app && npm ci`', '`cd api-permisos && npm ci`']],
    [
      'verificar',
      [
        '`cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test`',
        '`cd api-permisos && npm run typecheck && npm test`',
      ],
    ],
    [
      'probar la PR',
      [
        '`gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)`',
        '`(cd api-permisos && npm ci && npm test)`',
      ],
    ],
  ];
  for (const [clave, bloques] of esperado) {
    const f = fila(md, clave);
    for (const b of bloques) assert.ok(f.includes(b), `falta ${b} en la fila ${clave}`);
    assert.equal(f.split('|').length, 4, `la fila ${clave} debe tener dos columnas`);
  }
});

test('CA-P3: el README de la API documenta comandos, pruebas, auditoría y seguridad', () => {
  const md = leer('../README.md');
  for (const s of [
    'npm start', 'PUERTO', '8022', 'P-0003', 'P-9999', '`ana`', '`beto`', 'X-User',
    'FuenteHechos<HechoPermisos>', 'leerDesde', 'cursor_invalido', '127.0.0.1',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!/P-001\b/.test(md), 'no debe quedar P-001');
  assert.ok(!md.includes('## Pendiente'), 'no debe quedar la sección Pendiente');
});

test('CA-P3: la fila «API de permisos» del README raíz ya no dice pendiente y muestra npm start', () => {
  const md = leer('../../README.md');
  const f = fila(md, 'API de permisos');
  assert.ok(f.includes('cd api-permisos && npm start'));
  assert.ok(!f.includes('pendiente'));
});
