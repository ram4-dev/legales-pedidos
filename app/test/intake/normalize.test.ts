import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message } from './helpers.ts';
import {
  STOPWORDS, cleanBody, sameCounterparty, normalizeText, words, textOf, counterpartyTokens,
} from '../../src/intake/normalize.ts';

test('cleanBody drops `>` quotes and the `-- ` signature, and cuts at `El … escribió:`', () => {
  assert.equal(cleanBody('Hola\n> texto citado\n  \t> otra cita\nChau'), 'Hola\nChau');
  assert.equal(cleanBody('Necesito un NDA\n-- \nLaura Gómez\nLegales'), 'Necesito un NDA');
  assert.equal(cleanBody('Pedido nuevo\r\nEl lun, 16 nov 2026, Laura <laura@empresa.test> escribió:\r\n> viejo'), 'Pedido nuevo');
  assert.equal(cleanBody('Pedido\nOn Mon, Laura <laura@empresa.test> wrote:\n> old'), 'Pedido');
  assert.equal(cleanBody('Pedido\n----- Mensaje original -----\nviejo'), 'Pedido');
  assert.equal(cleanBody('Pedido\n---Original Message---\nold'), 'Pedido');
  assert.equal(cleanBody('Una línea\n  con espacios  '), 'Una línea\n  con espacios  ');
  assert.equal(cleanBody(''), '');
});

test('normalizeText drops accents and punctuation (`Logística S.A.` → `logistica s a`)', () => {
  assert.equal(normalizeText('Logística S.A.'), 'logistica s a');
  assert.equal(normalizeText('Año'), 'ano');
  assert.equal(normalizeText('  Hola,   MUNDO!! '), 'hola mundo');
  assert.equal(normalizeText(''), '');
});

test('words drops stopwords and words shorter than 3 letters', () => {
  assert.deepEqual(words('Hola, necesito un NDA con Acme para el año'), new Set(['nda', 'acme', 'ano']));
  assert.deepEqual(words(''), new Set());
  assert.ok(STOPWORDS.has('necesito'));
});

test('counterpartyTokens ignores corporate suffixes', () => {
  assert.deepEqual(counterpartyTokens('Acme Logística S.A.'), ['acme', 'logistica']);
  assert.deepEqual(counterpartyTokens('Beta Transportes SRL'), ['beta', 'transportes']);
  assert.deepEqual(counterpartyTokens('Gamma SAS'), ['gamma']);
  assert.deepEqual(counterpartyTokens('Acme acme Acme'), ['acme']);
  assert.deepEqual(counterpartyTokens(''), []);
});

test('sameCounterparty: `Acme Logística` = `Acme Logística S.A.`, ≠ `Beta Transportes S.A.`, empty → false', () => {
  assert.equal(sameCounterparty('Acme Logística', 'Acme Logística S.A.'), true);
  assert.equal(sameCounterparty('Acme Logística S.A.', 'Acme Logística'), true);
  assert.equal(sameCounterparty('Acme Logística', 'Beta Transportes S.A.'), false);
  assert.equal(sameCounterparty('', 'Acme Logística'), false);
  assert.equal(sameCounterparty('Acme Logística', ''), false);
  assert.equal(sameCounterparty('S.A.', 'S.R.L.'), false);
});

test('textOf joins subject and cleaned body', () => {
  const m = message({ subject: 'NDA con Acme', body: 'Hola\n> cita\n-- \nfirma' });
  assert.equal(textOf(m), 'NDA con Acme\nHola');
  assert.equal(textOf(message({ body: 'Solo cuerpo' })), '\nSolo cuerpo');
});
