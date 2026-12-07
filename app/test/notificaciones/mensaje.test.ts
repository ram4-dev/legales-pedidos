import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOMBRES_CAMPO } from '../../src/contrato/index.ts';
import { PEDIDO_DE_DATO, redactarAviso } from '../../src/notificaciones/index.ts';
import type { Notificacion } from '../../src/notificaciones/index.ts';
import { clasificar } from '../../../intake/src/clasificar.ts';
import { extraerCampos } from '../../../intake/src/extraer.ts';

const base = { hechoId: 'intake:1', pedidoId: 'P-0015', para: 'laura.gomez@empresa.test', en: '2026-12-01T09:00:00.000Z' } as const;

test('aviso de faltan_datos: un mensaje que pide cada dato, en orden, y se responde en el hilo', () => {
  const n: Notificacion = { ...base, motivo: 'faltan_datos', estado: 'incompleto', faltan: ['tipo'] };
  const m = redactarAviso(n);
  assert.equal(m.titulo, 'P-0015: Legales necesita más datos');
  assert.match(m.mensaje, /^Hola\. Recibimos tu pedido P-0015\./);
  assert.match(m.mensaje, /- Qué necesitás: un NDA \(acuerdo de confidencialidad\), un contrato con un proveedor o la revisión de un documento/);
  assert.match(m.mensaje, /Respondé este mensaje/);
  assert.doesNotMatch(m.mensaje, /@|Acme/);
});

test('cada campo que puede faltar tiene su pedido de dato', () => {
  for (const c of NOMBRES_CAMPO) assert.ok(PEDIDO_DE_DATO[c].length > 0, c);
});

test('una respuesta con las etiquetas del aviso la lee el Intake', () => {
  const respuesta = 'Contraparte: Acme SA\nPropósito: evaluar una integración\nObjeto del servicio: limpieza de oficinas\nPlazo: 12 meses';
  assert.deepEqual(extraerCampos(respuesta), {
    contraparte: 'Acme SA', proposito: 'evaluar una integración', objeto_servicio: 'limpieza de oficinas', plazo: '12 meses',
  });
  for (const [texto, tipo] of [['Es un NDA', 'nda'], ['Es un contrato con un proveedor', 'proveedor'], ['Es la revisión de un documento que nos mandaron', 'revision_documento']] as const) {
    assert.equal(clasificar(texto), tipo, texto);
  }
});

test('avisos de tomado y completado', () => {
  assert.deepEqual(redactarAviso({ ...base, motivo: 'tomado', estado: 'en_plantilla' }), {
    titulo: 'P-0015: Legales ya lo está trabajando',
    mensaje: 'Hola. Tu pedido P-0015 ya lo tomó alguien de Legales y está con la plantilla estándar. Te avisamos cuando esté listo.\n\nLegales',
  });
  assert.equal(redactarAviso({ ...base, motivo: 'completado', estado: 'completado' }).titulo, 'P-0015: listo');
});
