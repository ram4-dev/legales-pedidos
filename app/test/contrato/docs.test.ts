import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-C2: el perfil de issue-workflow.md tiene preparar, verificar y probar la PR de intake y app, y la fila paquetes', () => {
  const md = leer('../../../docs/issue-workflow.md');
  assert.ok(fila(md, 'preparar').includes('`cd intake && npm ci && cd ../app && npm ci`'));
  assert.ok(
    fila(md, 'verificar').includes(
      '`cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test`',
    ),
  );
  assert.ok(
    fila(md, 'probar la PR').includes(
      '`gh pr checkout <PR> && (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test)`',
    ),
  );
  const paquetes = fila(md, 'paquetes');
  for (const s of ['api-permisos/', 'front/', '"type": "module"', 'package-lock.json', 'app/src/']) {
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
