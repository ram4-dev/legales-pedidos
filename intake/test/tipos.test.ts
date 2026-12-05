import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje } from './ayudas.ts';

test('mensaje({}) devuelve los valores por defecto', () => {
  const m = mensaje({});
  assert.equal(m.canal, 'correo');
  assert.equal(m.remitente, 'laura.gomez@empresa.test');
  assert.equal(m.recibidoEn, '2026-11-16T13:00:00.000Z');
  assert.equal(m.cuerpo, '');
  assert.deepEqual(m.hiloOrigen, []);
  assert.deepEqual(m.adjuntos, []);
  assert.equal(m.asunto, undefined);
  assert.ok(m.idOrigen.length > 0);
});

test('idOrigen por defecto es único entre llamadas', () => {
  assert.notEqual(mensaje({}).idOrigen, mensaje({}).idOrigen);
});

test('el parcial pisa los valores por defecto', () => {
  const m = mensaje({ canal: 'chat', idOrigen: 'chat:c01', cuerpo: 'hola' });
  assert.equal(m.canal, 'chat');
  assert.equal(m.idOrigen, 'chat:c01');
  assert.equal(m.cuerpo, 'hola');
  assert.equal(m.remitente, 'laura.gomez@empresa.test');
});
