import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LABELS, extractFields } from '../../src/intake/extract.ts';
import type { ExtractableField } from '../../src/intake/types.ts';

test('every label in the table, including `Razón social:` with an accent', () => {
  for (const field of Object.keys(LABELS) as ExtractableField[]) {
    for (const label of LABELS[field]) {
      const text = `${label.toUpperCase()}: valor de ejemplo`;
      assert.deepEqual(extractFields(text), { [field]: 'valor de ejemplo' }, label);
    }
  }
  assert.deepEqual(
    extractFields('Razón social: Zeta Seguridad S.A.\nPropósito: proteger el modelo de datos'),
    { counterparty: 'Zeta Seguridad S.A.', purpose: 'proteger el modelo de datos' },
  );
  assert.deepEqual(extractFields('Duración: 3 meses'), { term: '3 meses' });
  assert.deepEqual(extractFields('Para qué: validar la integración'), { purpose: 'validar la integración' });
});

test('labels with bullets, CRLF, first line wins and value cut at 200', () => {
  assert.deepEqual(
    extractFields('- Cliente: Beta SRL\r\n* Plazo: 6 meses\r\nCliente: Otra S.A.'),
    { counterparty: 'Beta SRL', term: '6 meses' },
  );
  assert.equal(extractFields(`Motivo: ${'x'.repeat(300)}`).purpose?.length, 200);
});

test('the label beats the pattern', () => {
  const fields = extractFields('Contraparte: Beta SRL\nHablar con Gamma Software S.A. para firmar el acuerdo');
  assert.equal(fields.counterparty, 'Beta SRL');
});

test('an empty label falls back to the pattern', () => {
  assert.deepEqual(extractFields('Plazo:\nvigencia 6 meses'), { term: '6 meses' });
  assert.deepEqual(extractFields('Plazo:   \nTenemos 10 días'), { term: '10 días' });
});

test('counterparty with suffix and with `con`', () => {
  assert.deepEqual(
    extractFields('Necesito un NDA con Acme Logística para evaluar la integración de envíos.'),
    { counterparty: 'Acme Logística', purpose: 'evaluar la integración de envíos' },
  );
  assert.deepEqual(
    extractFields('Contrato de servicio con Limpiezas Sur S.R.L., limpieza de oficinas, 12 meses'),
    { counterparty: 'Limpiezas Sur S.R.L.', term: '12 meses' },
  );
  assert.equal(
    extractFields('Revisar el contrato que nos mandó Gamma Software S.A. por licencias').counterparty,
    'Gamma Software S.A.',
  );
  assert.equal(extractFields('Acuerdo con Omega Datos S.A.').counterparty, 'Omega Datos S.A.');
  // a final period ends the run: it does not drag in the next sentence
  assert.equal(extractFields('Es un NDA con Acme. Necesito algo').counterparty, 'Acme');
  // a line break ends the run
  assert.equal(extractFields('NDA con Acme\nLogística').counterparty, 'Acme');
  // `con` not followed by a capital does not count
  assert.equal(extractFields('NDA con acme').counterparty, undefined);
});

test('purpose, service scope and term by pattern', () => {
  assert.deepEqual(
    extractFields('Queremos un servicio de limpieza de oficinas, para cuidar el edificio. Vigencia 18 semanas'),
    { purpose: 'cuidar el edificio', service_scope: 'limpieza de oficinas', term: '18 semanas' },
  );
  assert.equal(extractFields('Suministro de papel, 2 años').service_scope, 'papel');
  assert.deepEqual(extractFields('Objeto: catering para eventos\nPlazo: 6 meses'), {
    service_scope: 'catering para eventos',
    term: '6 meses',
  });
  assert.equal(extractFields('Es por 1 año').term, undefined);
});

test('no data → {}', () => {
  assert.deepEqual(extractFields('Tengo que firmar algo'), {});
  assert.deepEqual(extractFields(''), {});
  assert.deepEqual(extractFields('Plazo:\nMotivo:   '), {});
});

test('purpose by pattern drops values shorter than 8 characters after trimming', () => {
  assert.deepEqual(extractFields('para ' + ' '.repeat(1000) + 'x'), {});
});

test('counterparty by pattern is cut at the maximum length', () => {
  const fields = extractFields('con ' + 'A'.repeat(1000));
  assert.ok((fields.counterparty ?? '').length <= 200);
});
