import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-N24: el README raíz ubica src/lectura y los módulos de #23 y ya no los marca pendientes', () => {
  const md = leer('../../../README.md');
  const inicio = md.indexOf('## Estructura del repo');
  assert.ok(inicio >= 0, 'falta la sección «Estructura del repo»');
  const resto = md.slice(inicio + 3);
  const fin = resto.indexOf('\n## ');
  const seccion = fin >= 0 ? resto.slice(0, fin) : resto;
  for (const s of ['src/lectura/', 'src/notificaciones/', 'src/auditoria/', 'src/metricas/']) {
    assert.ok(seccion.includes(s), `falta «${s}»`);
  }
  assert.ok(!seccion.includes('(#23, pendiente)'), 'los módulos de #23 siguen marcados pendientes');
  const f = fila(md, 'Notificaciones, auditoría, métricas');
  assert.ok(!f.includes('Pendiente'), 'la fila sigue diciendo «Pendiente»');
});

test('CA-N24: app/README.md explica lectura, los tres módulos, sincronizar y que no envían nada', () => {
  const md = leer('../../README.md');
  for (const s of [
    'src/lectura/', 'crearNotificaciones', 'crearAuditoria', 'crearMetricas', 'sincronizar', 'en memoria', 'no envían nada',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
});

test('CA-N24: docs/decisiones.md marca los dos controles como hechos en la app (en memoria)', () => {
  const md = leer('../../../docs/decisiones.md');
  for (const clave of ['Auditoría de solo agregar', 'Logs y notificaciones sin contenido']) {
    assert.ok(fila(md, clave).trimEnd().endsWith('| Hecho en la app (en memoria) |'), `«${clave}» no está hecho`);
  }
});
