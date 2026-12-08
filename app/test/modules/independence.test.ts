import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// app y la API de permisos comparten solo el contrato neutro de la raíz (contrato/). app/src no importa nada de
// api-permisos ni tiene las reglas de permisos: para saber qué ve cada uno, le pregunta a la API.
const SRC = new URL('../../src/', import.meta.url);
const sources = (): { name: string; text: string }[] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.ts')).map((name) => ({ name, text: readFileSync(new URL(name, SRC), 'utf8') }));

test('independencia: app/src no importa nada de api-permisos', () => {
  for (const { name, text } of sources()) assert.doesNotMatch(text, /from\s+'[^']*permissions-api\//, name);
});

test('independencia: app/src no tiene las reglas de permisos', () => {
  for (const { name, text } of sources()) {
    for (const rule of [/\bfunction roleOn\b/, /\bWHAT_SEES\b/, /\bfunction visibleFields\b/, /\bfunction canAccess\b/, /\bfunction decideVisible\b/]) {
      assert.doesNotMatch(text, rule, `${name}: ${String(rule)}`);
    }
  }
});
