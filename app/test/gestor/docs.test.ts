import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-T31: el README raíz marca Triage y Gestor como mocks sin estado', () => {
  const md = leer('../../../README.md');
  const i = md.indexOf('## Estructura del repo');
  assert.ok(i >= 0, 'falta la sección «Estructura del repo»');
  const resto = md.slice(i + 1);
  const j = resto.indexOf('\n## ');
  const estructura = j < 0 ? resto : resto.slice(0, j);
  assert.ok(estructura.includes('src/triage/'));
  assert.ok(estructura.includes('src/gestor/'));
  assert.ok(!estructura.includes('(#21, pendiente)'));
  for (const pieza of ['Triage', 'Gestor de pedidos']) {
    assert.ok(fila(md, pieza).includes('Mock sin estado en'), `«${pieza}» no dice «Mock sin estado en»`);
  }
});

test('CA-T31: app/README.md explica el Triage y el Gestor', () => {
  const md = leer('../../README.md');
  for (const s of [
    '## Triage', '## Gestor', 'CRITERIOS_POR_TIPO', 'validar con Legales', 'crearGestor',
    'mocks sin estado', 'datos ficticios fijos', 'ejecutar', 'ficha', 'cola', 'leerDesde', 'crearRepositorioMock', 'queda pendiente',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
});
