import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const row = (md: string, key: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${key} |`));
  assert.ok(f, `falta la fila «${key}»`);
  return f;
};

test('CA-N24: el README raíz ubica src/lectura y los módulos de #23 y ya no los marca pendientes', () => {
  const md = read('../../../README.md');
  const start = md.indexOf('## Estructura del repo');
  assert.ok(start >= 0, 'falta la sección «Estructura del repo»');
  const rest = md.slice(start + 3);
  const end = rest.indexOf('\n## ');
  const section = end >= 0 ? rest.slice(0, end) : rest;
  for (const s of ['src/reader/', 'src/notifications/', 'src/audit/', 'src/metrics/']) {
    assert.ok(section.includes(s), `falta «${s}»`);
  }
  assert.ok(!section.includes('(#23, pendiente)'), 'los módulos de #23 siguen marcados pendientes');
  const f = row(md, 'Notificaciones, auditoría, métricas');
  assert.ok(!f.includes('Pendiente'), 'la fila sigue diciendo «Pendiente»');
});

test('CA-N24: app/README.md explica lectura, los tres módulos, sincronizar y que no envían nada', () => {
  const md = read('../../README.md');
  for (const s of [
    'src/reader/', 'createNotifications', 'createAudit', 'createMetrics', 'sync', 'en memoria', 'no envían nada',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
});

test('CA-N24: docs/decisiones.md marca los dos controles como hechos en la app (en memoria)', () => {
  const md = read('../../../docs/decisions.md');
  for (const key of ['Auditoría de solo agregar', 'Logs y notificaciones sin contenido']) {
    assert.ok(row(md, key).trimEnd().endsWith('| Hecho en la app (en memoria) |'), `«${key}» no está hecho`);
  }
});
