import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-T31: el README raíz marca Triage como mock sin estado y el Gestor como en memoria', () => {
  const md = leer('../../../README.md');
  const i = md.indexOf('## Estructura del repo');
  assert.ok(i >= 0, 'falta la sección «Estructura del repo»');
  const resto = md.slice(i + 1);
  const j = resto.indexOf('\n## ');
  const estructura = j < 0 ? resto : resto.slice(0, j);
  assert.ok(estructura.includes('src/triage/'));
  assert.ok(estructura.includes('src/gestor/'));
  assert.ok(!estructura.includes('(#21, pendiente)'));
  assert.ok(fila(md, 'Triage').includes('Mock sin estado en'), '«Triage» no dice «Mock sin estado en»');
  assert.ok(fila(md, 'Gestor de pedidos').includes('En memoria en'), '«Gestor de pedidos» no dice «En memoria en»');
});

test('CA-T31: app/README.md explica el Triage y el Gestor', () => {
  const md = leer('../../README.md');
  for (const s of [
    '## Triage', '## Gestor', 'CRITERIOS_POR_TIPO', 'validar con Legales', 'crearGestor',
    'mocks sin estado', 'datos ficticios fijos', 'ejecutar', 'ficha', 'cola', 'leerDesde', 'crearRepositorioMock',
    'crearGestorEnMemoria', 'crearRepositorioEnMemoria',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('queda pendiente'));
});
