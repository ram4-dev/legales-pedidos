import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SRC_INTAKE } from './rutas-de-prueba.ts';
import { clasificar } from '../../src/intake/clasificar.ts';
import { extraerCampos } from '../../src/intake/extraer.ts';
import {
  limpiarCuerpo, mismaContraparte, normalizarTexto, palabras, tokensContraparte,
} from '../../src/intake/normalizar.ts';

const MODULOS = ['normalizar', 'clasificar', 'extraer', 'validar'];
// Grupo con cuantificador adentro seguido de un cuantificador afuera.
const ANIDADA = /\((?:\?:)?[^()]*[*+}][^()]*\)[*+{]/g;

test('sin grupos cuantificados con cuantificador adentro (escaneo de `src/`)', () => {
  for (const modulo of MODULOS) {
    const fuente = readFileSync(join(SRC_INTAKE, `${modulo}.ts`), 'utf8');
    const coincidencias = [...fuente.matchAll(ANIDADA)].map((m) => m[0]);
    assert.deepEqual(coincidencias, [], `${modulo}.ts`);
  }
});

test('la heurística detecta una regex anidada de ejemplo', () => {
  const ejemplo = String.raw`/^(?:[A-Z]+\s+)+$/`;
  assert.equal([...ejemplo.matchAll(ANIDADA)].length, 1);
});

const HOSTILES: readonly [string, string][] = [
  ['Aaaa x20000', 'Aaaa '.repeat(20000)],
  ['con Aaaa x20000', 'con Aaaa '.repeat(20000)],
  ['para x20000', 'para '.repeat(20000)],
  ['espacios + para', ' '.repeat(100000) + 'para'],
];

test('entradas hostiles de 100 000 caracteres terminan en menos de 500 ms', () => {
  const funciones: [string, (t: string) => unknown][] = [
    ['extraerCampos', extraerCampos],
    ['clasificar', clasificar],
    ['normalizarTexto', normalizarTexto],
    ['limpiarCuerpo', limpiarCuerpo],
    ['palabras', palabras],
    ['tokensContraparte', tokensContraparte],
    ['mismaContraparte', (t) => mismaContraparte(t, t)],
  ];
  for (const [nombreEntrada, entrada] of HOSTILES) {
    assert.ok(entrada.length >= 100000, nombreEntrada);
    for (const [nombreFuncion, funcion] of funciones) {
      const inicio = performance.now();
      funcion(entrada);
      const ms = performance.now() - inicio;
      assert.ok(ms < 500, `${nombreFuncion} con ${nombreEntrada}: ${Math.round(ms)} ms`);
    }
  }
});
