import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `falta la fila «${key}»`);
  return f;
};

test('CA-T31: el README raíz marca Triage como mock sin estado y el Gestor como en memoria', () => {
  const md = read('../../../README.md');
  const i = md.indexOf('## Estructura del repo');
  assert.ok(i >= 0, 'falta la sección «Estructura del repo»');
  const rest = md.slice(i + 1);
  const j = rest.indexOf('\n## ');
  const structure = j < 0 ? rest : rest.slice(0, j);
  assert.ok(structure.includes('src/triage/'));
  assert.ok(structure.includes('src/manager/'));
  assert.ok(!structure.includes('(#21, pendiente)'));
  assert.ok(row(md, 'Triage').includes('Mock sin estado en'), '«Triage» no dice «Mock sin estado en»');
  assert.ok(row(md, 'Gestor de pedidos').includes('En memoria en'), '«Gestor de pedidos» no dice «En memoria en»');
});

test('CA-T31: app/README.md explica el Triage y el Gestor', () => {
  const md = read('../../README.md');
  for (const s of [
    '## Triage', '## Gestor', 'CRITERIA_BY_TYPE', 'validar con Legales', 'createManager',
    'mocks sin estado', 'datos ficticios fijos', 'run', 'summary', 'queue', 'readSince', 'createMockRepository',
    'createManagerInMemory', 'createRepositoryInMemory',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('queda pendiente'));
});
