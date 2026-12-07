import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ETIQUETAS, extraerCampos } from '../../src/intake/extraer.ts';
import type { CampoExtraible } from '../../src/intake/tipos.ts';

test('cada etiqueta de la tabla, incluida `Razón social:` con acento', () => {
  for (const campo of Object.keys(ETIQUETAS) as CampoExtraible[]) {
    for (const etiqueta of ETIQUETAS[campo]) {
      const texto = `${etiqueta.toUpperCase()}: valor de ejemplo`;
      assert.deepEqual(extraerCampos(texto), { [campo]: 'valor de ejemplo' }, etiqueta);
    }
  }
  assert.deepEqual(
    extraerCampos('Razón social: Zeta Seguridad S.A.\nPropósito: proteger el modelo de datos'),
    { contraparte: 'Zeta Seguridad S.A.', proposito: 'proteger el modelo de datos' },
  );
  assert.deepEqual(extraerCampos('Duración: 3 meses'), { plazo: '3 meses' });
  assert.deepEqual(extraerCampos('Para qué: validar la integración'), { proposito: 'validar la integración' });
});

test('etiquetas con viñetas, CRLF, primera línea gana y valor cortado a 200', () => {
  assert.deepEqual(
    extraerCampos('- Cliente: Beta SRL\r\n* Plazo: 6 meses\r\nCliente: Otra S.A.'),
    { contraparte: 'Beta SRL', plazo: '6 meses' },
  );
  assert.equal(extraerCampos(`Motivo: ${'x'.repeat(300)}`).proposito?.length, 200);
});

test('la etiqueta gana al patrón', () => {
  const campos = extraerCampos('Contraparte: Beta SRL\nHablar con Gamma Software S.A. para firmar el acuerdo');
  assert.equal(campos.contraparte, 'Beta SRL');
});

test('etiqueta vacía cae al patrón', () => {
  assert.deepEqual(extraerCampos('Plazo:\nvigencia 6 meses'), { plazo: '6 meses' });
  assert.deepEqual(extraerCampos('Plazo:   \nTenemos 10 días'), { plazo: '10 días' });
});

test('contraparte con sufijo y con `con`', () => {
  assert.deepEqual(
    extraerCampos('Necesito un NDA con Acme Logística para evaluar la integración de envíos.'),
    { contraparte: 'Acme Logística', proposito: 'evaluar la integración de envíos' },
  );
  assert.deepEqual(
    extraerCampos('Contrato de servicio con Limpiezas Sur S.R.L., limpieza de oficinas, 12 meses'),
    { contraparte: 'Limpiezas Sur S.R.L.', plazo: '12 meses' },
  );
  assert.equal(
    extraerCampos('Revisar el contrato que nos mandó Gamma Software S.A. por licencias').contraparte,
    'Gamma Software S.A.',
  );
  assert.equal(extraerCampos('Acuerdo con Omega Datos S.A.').contraparte, 'Omega Datos S.A.');
  // un punto final corta la corrida: no arrastra la oración siguiente
  assert.equal(extraerCampos('Es un NDA con Acme. Necesito algo').contraparte, 'Acme');
  // un salto de línea corta la corrida
  assert.equal(extraerCampos('NDA con Acme\nLogística').contraparte, 'Acme');
  // `con` sin mayúscula siguiente no cuenta
  assert.equal(extraerCampos('NDA con acme').contraparte, undefined);
});

test('propósito, objeto y plazo por patrón', () => {
  assert.deepEqual(
    extraerCampos('Queremos un servicio de limpieza de oficinas, para cuidar el edificio. Vigencia 18 semanas'),
    { proposito: 'cuidar el edificio', objeto_servicio: 'limpieza de oficinas', plazo: '18 semanas' },
  );
  assert.equal(extraerCampos('Suministro de papel, 2 años').objeto_servicio, 'papel');
  assert.deepEqual(extraerCampos('Objeto: catering para eventos\nPlazo: 6 meses'), {
    objeto_servicio: 'catering para eventos',
    plazo: '6 meses',
  });
  assert.equal(extraerCampos('Es por 1 año').plazo, undefined);
});

test('sin datos → {}', () => {
  assert.deepEqual(extraerCampos('Tengo que firmar algo'), {});
  assert.deepEqual(extraerCampos(''), {});
  assert.deepEqual(extraerCampos('Plazo:\nMotivo:   '), {});
});

test('el propósito por patrón descarta valores de menos de 8 caracteres tras recortar', () => {
  assert.deepEqual(extraerCampos('para ' + ' '.repeat(1000) + 'x'), {});
});

test('la contraparte por patrón se corta al largo máximo', () => {
  const campos = extraerCampos('con ' + 'A'.repeat(1000));
  assert.ok((campos.contraparte ?? '').length <= 200);
});
