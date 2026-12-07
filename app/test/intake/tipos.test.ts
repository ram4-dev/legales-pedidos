import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje } from './ayudas.ts';
import { APP, SRC_INTAKE } from './rutas-de-prueba.ts';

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

test('claves undefined del parcial no pisan los valores por defecto', () => {
  assert.equal(mensaje({ canal: undefined }).canal, 'correo');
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

// --- criterios verificables en runtime / typecheck ---
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DetalleEvento, ErrorLectura, EstadoIntake, EventoAuditoria } from '../../src/intake/tipos.ts';

test('tipos.ts no contiene any ni TODO', () => {
  const src = readFileSync(join(SRC_INTAKE, 'tipos.ts'), 'utf8');
  assert.doesNotMatch(src, /\bany\b/);
  assert.doesNotMatch(src, /TODO/);
});

test('.gitignore de app/ ignora node_modules/ y los reportes del Intake', () => {
  const lineas = readFileSync(join(APP, '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
  for (const patron of ['node_modules/', 'reporte.json', 'reporte-prueba-*.json']) {
    assert.ok(lineas.includes(patron), `falta ${patron}`);
  }
});

test('package-lock.json existe', () => {
  assert.ok(readFileSync(join(APP, 'package-lock.json'), 'utf8').length > 0);
});

test('DetalleEvento es cerrado (verificado por typecheck)', () => {
  // @ts-expect-error cuerpo no es clave permitida
  const a: DetalleEvento = { cuerpo: 'x' };
  // @ts-expect-error asunto no es clave permitida
  const b: DetalleEvento = { asunto: 'x' };
  // @ts-expect-error adjuntos no es clave permitida
  const c: DetalleEvento = { adjuntos: [] };
  const ok: DetalleEvento = { idOrigen: 'correo:m01', canal: 'correo' };
  assert.ok(a && b && c && ok);
});

test('DetalleEvento rechaza una variable MensajeEntrante (verificado por typecheck)', () => {
  const m = mensaje({});
  // @ts-expect-error una variable MensajeEntrante no es un DetalleEvento
  const d: DetalleEvento = m;
  // @ts-expect-error el spread de MensajeEntrante tampoco
  const e: EventoAuditoria = { en: 'x', actor: 'intake', pedidoId: 'p', accion: 'pedido_creado', detalle: m };
  assert.ok(d && e);
});

test('estados y motivos son uniones cerradas (verificado por typecheck)', () => {
  // @ts-expect-error estado fuera del conjunto
  const e: EstadoIntake = 'otro';
  // @ts-expect-error motivo fuera del conjunto
  const l: ErrorLectura = { archivo: 'correo/m01.eml', motivo: 'otro' };
  const ok: ErrorLectura = { archivo: 'correo/m01.eml', motivo: 'eml_invalido' };
  assert.ok(e && l && ok);
});

// --- CA-C8: el vocabulario tiene un solo dueño ---
import type { AccionAuditoria, Canal, MotivoFusion, NombreCampo, TipoConocido, TipoPedido } from '../../src/intake/tipos.ts';
import type * as Vocabulario from '../../src/contrato/vocabulario.ts';

test('CA-C8: tipos.ts re-exporta el vocabulario del contrato y no lo redefine (typecheck y fuente)', () => {
  // @ts-expect-error el contrato no acepta este canal
  const canal: Canal = 'fax';
  // @ts-expect-error el contrato no acepta esta acción
  const accion: AccionAuditoria = 'otra';
  const iguales: [Canal, TipoPedido, TipoConocido, MotivoFusion, NombreCampo, AccionAuditoria] =
    ['chat', 'nda', 'proveedor', 'hilo', 'plazo', 'pedido_creado'];
  const delContrato: [Vocabulario.Canal, Vocabulario.TipoPedido, Vocabulario.TipoConocido, Vocabulario.MotivoFusion, Vocabulario.NombreCampo, Vocabulario.AccionIntake] = iguales;
  assert.ok(canal && accion && delContrato);

  const src = readFileSync(join(SRC_INTAKE, 'tipos.ts'), 'utf8');
  assert.match(src, /export type \{[^}]*\} from '\.\.\/contrato\/vocabulario\.ts'/);
  for (const nombre of ['Canal', 'TipoPedido', 'TipoConocido', 'EstadoIntake', 'MotivoFusion', 'NombreCampo']) {
    assert.doesNotMatch(src, new RegExp(`export type ${nombre}\\s*=`));
  }
  assert.match(src, /export type AccionAuditoria = AccionIntake;/);
  assert.doesNotMatch(src, /export type AccionAuditoria =\s*\|/);
});
