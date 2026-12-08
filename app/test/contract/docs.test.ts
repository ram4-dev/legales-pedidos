import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `falta la fila «${key}»`);
  return f;
};

test('CA-C2: el perfil de issue-workflow.md tiene preparar, verificar y probar la PR de app (con el Intake adentro), y la fila paquetes', () => {
  const md = read('../../../docs/issue-workflow.md');
  assert.ok(row(md, 'preparar').includes('`cd app && npm ci`'));
  assert.ok(
    row(md, 'verificar').includes(
      '`cd app && npm run typecheck && npm test`',
    ),
  );
  assert.ok(
    row(md, 'probar la PR').includes(
      '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
    ),
  );
  const packages = row(md, 'paquetes');
  for (const s of ['permissions-api/', 'front/', '"type": "module"', 'package-lock.json', 'app/src/', 'app/src/intake/']) {
    assert.ok(packages.includes(s), `falta «${s}» en la fila paquetes`);
  }
});

test('CA-C3: el README raíz ubica app/src/contrato, los módulos de #21 y #23, permissions-api/ y front/', () => {
  const md = read('../../../README.md');
  const start = md.indexOf('## Estructura del repo');
  assert.ok(start >= 0, 'falta la sección «Estructura del repo»');
  const rest = md.slice(start + 3);
  const end = rest.indexOf('\n## ');
  const section = end >= 0 ? rest.slice(0, end) : rest;
  for (const s of [
    'app/', 'src/contract/', 'src/triage/', 'src/manager/', 'src/notifications/',
    'src/audit/', 'src/metrics/', 'permissions-api/', 'front/',
  ]) {
    assert.ok(section.includes(s), `falta «${s}»`);
  }
});

test('CA-31-13: los docs no mandan a correr ni a leer un paquete intake/ aparte', () => {
  const files = [
    '../../../README.md',
    '../../README.md',
    '../../../front/README.md',
    '../../../docs/issue-workflow.md',
    '../../src/intake/README.md',
  ];
  for (const rel of files) {
    const md = read(rel);
    assert.ok(!/cd intake\b/.test(md), `${rel} manda a «cd intake»`);
    assert.ok(!/(^|[^/\w-])intake\/(src|test|fixtures|README|package)/.test(md), `${rel} apunta a una carpeta intake/ de la raíz`);
    assert.ok(!md.includes('`intake/`'), `${rel} nombra «\`intake/\`»`);
  }
});
