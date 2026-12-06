import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('CA-S5: el .gitignore raíz ignora *.sqlite, *.sqlite-*, *.db y *.db-*', () => {
  const lineas = leer('../../.gitignore').split(/\r?\n/).map((l) => l.trim());
  for (const patron of ['*.sqlite', '*.sqlite-*', '*.db', '*.db-*']) {
    assert.ok(lineas.includes(patron), `falta ${patron}`);
  }
});

test('CA-S19: el README documenta INTAKE_BASE, la API, la regla de fuera de orden, que la base tiene contenido y que va en infraestructura aprobada', () => {
  const readme = leer('../README.md');
  for (const s of ['INTAKE_BASE', 'abrirStore', 'procesarNuevos', 'leerCursor', 'infraestructura aprobada', '0600', 'contenido', 'fuera de orden']) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
  assert.ok(!readme.includes('todo el estado vive en memoria'));
});
