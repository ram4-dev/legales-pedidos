import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// app y la API de permisos comparten solo el contrato neutro de la raíz (contrato/). app/src no importa nada de
// api-permisos ni tiene las reglas de permisos: para saber qué ve cada uno, le pregunta a la API.
const SRC = new URL('../../src/', import.meta.url);
const fuentes = (): { nombre: string; texto: string }[] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.ts')).map((nombre) => ({ nombre, texto: readFileSync(new URL(nombre, SRC), 'utf8') }));

test('independencia: app/src no importa nada de api-permisos', () => {
  for (const { nombre, texto } of fuentes()) assert.doesNotMatch(texto, /from\s+'[^']*api-permisos\//, nombre);
});

test('independencia: app/src no tiene las reglas de permisos', () => {
  for (const { nombre, texto } of fuentes()) {
    for (const regla of [/\bfunction rolSobre\b/, /\bQUE_VE\b/, /\bfunction camposVisibles\b/, /\bfunction puedeAcceder\b/, /\bfunction decidirVisibles\b/]) {
      assert.doesNotMatch(texto, regla, `${nombre}: ${String(regla)}`);
    }
  }
});
