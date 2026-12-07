import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-C2: el perfil de issue-workflow.md tiene preparar, verificar y probar la PR de app (con el Intake adentro), y la fila paquetes', () => {
  const md = leer('../../../docs/issue-workflow.md');
  assert.ok(fila(md, 'preparar').includes('`cd app && npm ci`'));
  assert.ok(
    fila(md, 'verificar').includes(
      '`cd app && npm run typecheck && npm test`',
    ),
  );
  assert.ok(
    fila(md, 'probar la PR').includes(
      '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
    ),
  );
  const paquetes = fila(md, 'paquetes');
  for (const s of ['api-permisos/', 'front/', '"type": "module"', 'package-lock.json', 'app/src/', 'app/src/intake/']) {
    assert.ok(paquetes.includes(s), `falta «${s}» en la fila paquetes`);
  }
});

test('CA-C3: el README raíz ubica app/src/contrato, los módulos de #21 y #23, api-permisos/ y front/', () => {
  const md = leer('../../../README.md');
  const inicio = md.indexOf('## Estructura del repo');
  assert.ok(inicio >= 0, 'falta la sección «Estructura del repo»');
  const resto = md.slice(inicio + 3);
  const fin = resto.indexOf('\n## ');
  const seccion = fin >= 0 ? resto.slice(0, fin) : resto;
  for (const s of [
    'app/', 'src/contrato/', 'src/triage/', 'src/gestor/', 'src/notificaciones/',
    'src/auditoria/', 'src/metricas/', 'api-permisos/', 'front/',
  ]) {
    assert.ok(seccion.includes(s), `falta «${s}»`);
  }
});

test('CA-31-13: los docs no mandan a correr ni a leer un paquete intake/ aparte', () => {
  const archivos = [
    '../../../README.md',
    '../../README.md',
    '../../../front/README.md',
    '../../../docs/issue-workflow.md',
    '../../src/intake/README.md',
  ];
  for (const rel of archivos) {
    const md = leer(rel);
    assert.ok(!/cd intake\b/.test(md), `${rel} manda a «cd intake»`);
    assert.ok(!/(^|[^/\w-])intake\/(src|test|fixtures|README|package)/.test(md), `${rel} apunta a una carpeta intake/ de la raíz`);
    assert.ok(!md.includes('`intake/`'), `${rel} nombra «\`intake/\`»`);
  }
});
