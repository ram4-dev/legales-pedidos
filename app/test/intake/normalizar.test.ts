import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje } from './ayudas.ts';
import {
  STOPWORDS, limpiarCuerpo, mismaContraparte, normalizarTexto, palabras, textoDe, tokensContraparte,
} from '../../src/intake/normalizar.ts';

test('limpiarCuerpo quita citas `>` y firma `-- `, y corta en `El … escribió:`', () => {
  assert.equal(limpiarCuerpo('Hola\n> texto citado\n  \t> otra cita\nChau'), 'Hola\nChau');
  assert.equal(limpiarCuerpo('Necesito un NDA\n-- \nLaura Gómez\nLegales'), 'Necesito un NDA');
  assert.equal(limpiarCuerpo('Pedido nuevo\r\nEl lun, 16 nov 2026, Laura <laura@empresa.test> escribió:\r\n> viejo'), 'Pedido nuevo');
  assert.equal(limpiarCuerpo('Pedido\nOn Mon, Laura <laura@empresa.test> wrote:\n> old'), 'Pedido');
  assert.equal(limpiarCuerpo('Pedido\n----- Mensaje original -----\nviejo'), 'Pedido');
  assert.equal(limpiarCuerpo('Pedido\n---Original Message---\nold'), 'Pedido');
  assert.equal(limpiarCuerpo('Una línea\n  con espacios  '), 'Una línea\n  con espacios  ');
  assert.equal(limpiarCuerpo(''), '');
});

test('normalizarTexto quita acentos y puntuación (`Logística S.A.` → `logistica s a`)', () => {
  assert.equal(normalizarTexto('Logística S.A.'), 'logistica s a');
  assert.equal(normalizarTexto('Año'), 'ano');
  assert.equal(normalizarTexto('  Hola,   MUNDO!! '), 'hola mundo');
  assert.equal(normalizarTexto(''), '');
});

test('palabras descarta stopwords y palabras de menos de 3 letras', () => {
  assert.deepEqual(palabras('Hola, necesito un NDA con Acme para el año'), new Set(['nda', 'acme', 'ano']));
  assert.deepEqual(palabras(''), new Set());
  assert.ok(STOPWORDS.has('necesito'));
});

test('tokensContraparte ignora sufijos societarios', () => {
  assert.deepEqual(tokensContraparte('Acme Logística S.A.'), ['acme', 'logistica']);
  assert.deepEqual(tokensContraparte('Beta Transportes SRL'), ['beta', 'transportes']);
  assert.deepEqual(tokensContraparte('Gamma SAS'), ['gamma']);
  assert.deepEqual(tokensContraparte('Acme acme Acme'), ['acme']);
  assert.deepEqual(tokensContraparte(''), []);
});

test('mismaContraparte: `Acme Logística` = `Acme Logística S.A.`, ≠ `Beta Transportes S.A.`, vacío → false', () => {
  assert.equal(mismaContraparte('Acme Logística', 'Acme Logística S.A.'), true);
  assert.equal(mismaContraparte('Acme Logística S.A.', 'Acme Logística'), true);
  assert.equal(mismaContraparte('Acme Logística', 'Beta Transportes S.A.'), false);
  assert.equal(mismaContraparte('', 'Acme Logística'), false);
  assert.equal(mismaContraparte('Acme Logística', ''), false);
  assert.equal(mismaContraparte('S.A.', 'S.R.L.'), false);
});

test('textoDe junta asunto y cuerpo limpio', () => {
  const m = mensaje({ asunto: 'NDA con Acme', cuerpo: 'Hola\n> cita\n-- \nfirma' });
  assert.equal(textoDe(m), 'NDA con Acme\nHola');
  assert.equal(textoDe(mensaje({ cuerpo: 'Solo cuerpo' })), '\nSolo cuerpo');
});
