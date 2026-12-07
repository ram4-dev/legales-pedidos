import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { leerChat } from '../../../src/intake/lectores/chat.ts';
import { ErrorDeLectura } from '../../../src/intake/lectores/correo.ts';
import type { Directorio } from '../../../src/intake/tipos.ts';

const DIRECTORIO: Directorio = { U01: 'laura.gomez@empresa.test' };
const CONTENIDO = 'contenido ficticio';

function chat(parcial: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: 'c06',
    autor: 'U01',
    fecha: '2026-11-16T10:30:00-03:00',
    texto: 'Va el NDA con Acme',
    ...parcial,
  });
}

function motivoDe(json: string, directorio: Directorio = DIRECTORIO): string {
  try {
    leerChat('c.json', json, directorio);
  } catch (e) {
    assert.ok(e instanceof ErrorDeLectura, 'debe lanzar ErrorDeLectura');
    return e.motivo;
  }
  return assert.fail('no lanzó');
}

test('lee id, hilo, fecha y adjuntos con hash', () => {
  const b64 = Buffer.from(CONTENIDO).toString('base64');
  const m = leerChat('c06.json', chat({
    hilo: 'c05',
    canal: 'chat',
    adjuntos: [{ nombre: '../nda.pdf', tipoMime: 'application/pdf', contenidoBase64: b64 }],
  }), DIRECTORIO);
  assert.deepEqual(m, {
    canal: 'chat',
    idOrigen: 'chat:c06',
    hiloOrigen: ['chat:c05'],
    remitente: 'laura.gomez@empresa.test',
    recibidoEn: '2026-11-16T13:30:00.000Z',
    cuerpo: 'Va el NDA con Acme',
    adjuntos: [{
      nombre: 'nda.pdf',
      tipoMime: 'application/pdf',
      sha256: createHash('sha256').update(CONTENIDO).digest('hex'),
      bytes: CONTENIDO.length,
    }],
  });
  assert.equal('asunto' in m, false);
});

test('sin hilo ni adjuntos da []', () => {
  for (const extra of [{}, { hilo: null }, { hilo: '' }]) {
    const m = leerChat('c.json', chat(extra), DIRECTORIO);
    assert.deepEqual(m.hiloOrigen, []);
    assert.deepEqual(m.adjuntos, []);
  }
});

test('texto vacío es válido', () => {
  assert.equal(leerChat('c.json', chat({ texto: '' }), DIRECTORIO).cuerpo, '');
});

test('traduce el autor con el directorio y guarda el email en minúsculas', () => {
  assert.equal(leerChat('c.json', chat(), DIRECTORIO).remitente, 'laura.gomez@empresa.test');
  assert.equal(leerChat('c.json', chat(), { U01: 'Laura.Gomez@Empresa.TEST' }).remitente, 'laura.gomez@empresa.test');
});

test('autor fuera del directorio lanza autor_desconocido', () => {
  assert.equal(motivoDe(chat({ autor: 'U99' })), 'autor_desconocido');
  assert.equal(motivoDe(chat({ autor: 'constructor' })), 'autor_desconocido');
  assert.equal(motivoDe(chat({ autor: '__proto__' })), 'autor_desconocido');
});

test('JSON roto o que no es un objeto lanza json_invalido', () => {
  assert.equal(motivoDe('{ no es json'), 'json_invalido');
  assert.equal(motivoDe('[]'), 'json_invalido');
  assert.equal(motivoDe('null'), 'json_invalido');
  assert.equal(motivoDe('"texto"'), 'json_invalido');
});

test('campos obligatorios ausentes o de tipo incorrecto lanzan campo_faltante', () => {
  for (const clave of ['id', 'autor', 'fecha', 'texto']) {
    const datos = JSON.parse(chat()) as Record<string, unknown>;
    delete datos[clave];
    assert.equal(motivoDe(JSON.stringify(datos)), 'campo_faltante', `sin ${clave}`);
  }
  assert.equal(motivoDe(chat({ id: '' })), 'campo_faltante');
  assert.equal(motivoDe(chat({ id: 7 })), 'campo_faltante');
  assert.equal(motivoDe(chat({ texto: 5 })), 'campo_faltante');
  assert.equal(motivoDe(chat({ fecha: 'no es fecha' })), 'campo_faltante');
  assert.equal(motivoDe(chat({ fecha: 1763300000000 })), 'campo_faltante');
});

test('hilo o adjuntos con tipo incorrecto lanzan campo_faltante', () => {
  assert.equal(motivoDe(chat({ hilo: 5 })), 'campo_faltante');
  assert.equal(motivoDe(chat({ adjuntos: 'x' })), 'campo_faltante');
  assert.equal(motivoDe(chat({ adjuntos: [{ contenidoBase64: 'AA==' }] })), 'campo_faltante');
  assert.equal(motivoDe(chat({ adjuntos: [{ nombre: 'a.pdf' }] })), 'campo_faltante');
  assert.equal(motivoDe(chat({ adjuntos: [null] })), 'campo_faltante');
});

test('un campo faltante se informa antes que un autor desconocido', () => {
  assert.equal(motivoDe(chat({ autor: 'U99', fecha: undefined })), 'campo_faltante');
});

test('adjunto sin tipoMime usa application/octet-stream', () => {
  const m = leerChat('c.json', chat({ adjuntos: [{ nombre: 'a.bin', contenidoBase64: 'AAEC' }] }), DIRECTORIO);
  assert.equal(m.adjuntos[0]?.tipoMime, 'application/octet-stream');
  assert.equal(m.adjuntos[0]?.bytes, 3);
});

test('el mensaje del error no incluye contenido del archivo', () => {
  try {
    leerChat('c.json', chat({ texto: 'secreto-ficticio', autor: 'U99' }), DIRECTORIO);
    assert.fail('no lanzó');
  } catch (e) {
    assert.ok(e instanceof ErrorDeLectura);
    assert.equal(e.message, 'autor_desconocido');
  }
});
