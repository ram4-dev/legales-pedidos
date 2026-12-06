import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje } from './ayudas.ts';
import type { MensajeEntrante, VistaPedido } from '../src/tipos.ts';
import {
  UMBRAL_FUSION, UMBRAL_REVISION, VENTANA_HORAS, candidatoDe, confianzaDuplicado, jaccard,
} from '../src/similitud.ts';

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test';
const en = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const vista = (p: Partial<VistaPedido> & { id: string; mensajes: MensajeEntrante[] }): VistaPedido =>
  ({ tipo: 'nda', solicitantes: [L], hashes: new Set(), ...p });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_C02 = 'Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses';
const T_M03 = 'Revisar el contrato que nos mandó Gamma Software S.A. por licencias';
const T_C03 = 'Les paso de nuevo el contrato de Gamma Software S.A. para revisar';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';
const T_M08 = 'NDA con Beta Transportes S.A. para evaluar la integración del sistema de envíos';
const T_C07 = 'Contrato de servicio con Acme Logística, objeto transporte de muestras, para abastecer el laboratorio';
const T_C05 = 'Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?';
const adj = { nombre: 'a.pdf', tipoMime: 'application/pdf', sha256: 'aaa', bytes: 1 };

const m01 = mensaje({ idOrigen: 'm01@empresa.test', recibidoEn: en(0), cuerpo: T_M01 });
const vistaM01 = vista({ id: 'P-0001', mensajes: [m01], contraparte: 'Acme Logística S.A.' });
const vistaM02 = vista({
  id: 'P-0002', tipo: 'proveedor', solicitantes: [MR], contraparte: 'Limpiezas Sur S.R.L.',
  mensajes: [mensaje({ idOrigen: 'm02@empresa.test', recibidoEn: en(0), cuerpo: T_M02 })],
});

test('jaccard: iguales, disjuntos, vacíos y parcial', () => {
  assert.equal(jaccard(new Set(['a', 'b']), new Set(['a', 'b'])), 1);
  assert.equal(jaccard(new Set(['a']), new Set(['b'])), 0);
  assert.equal(jaccard(new Set(), new Set()), 0);
  assert.equal(jaccard(new Set(['a', 'b']), new Set(['b', 'c'])), 1 / 3);
});

test('candidatoDe extrae tipo, contraparte, palabras y hashes', () => {
  const c = candidatoDe(m01);
  assert.equal(c.tipo, 'nda');
  assert.equal(c.contraparte, 'Acme Logística S.A.');
  assert.ok(c.palabras.has('acme') && c.palabras.has('logistica'));
  assert.equal(c.hashes.size, 0);
  assert.equal(c.recibidoEn, m01.recibidoEn);
  const sin = candidatoDe(mensaje({ cuerpo: 'hola', adjuntos: [adj] }));
  assert.equal('contraparte' in sin, false);
  assert.deepEqual([...sin.hashes], ['aaa']);
});

test('CA-16: chat que repite el correo del mismo NDA supera el umbral de fusión', () => {
  const c = candidatoDe(mensaje({ canal: 'chat', recibidoEn: en(60), cuerpo: T_C01 }));
  assert.ok(confianzaDuplicado(c, vistaM01) >= UMBRAL_FUSION);
});

test('CA-17: contrato de servicio repetido por otra persona supera el umbral de fusión', () => {
  const c = candidatoDe(mensaje({ remitente: 'sofia.paz@empresa.test', recibidoEn: en(60), cuerpo: T_C02 }));
  assert.ok(confianzaDuplicado(c, vistaM02) >= UMBRAL_FUSION);
});

test('CA-16: mismo PDF y misma contraparte supera el umbral de fusión', () => {
  const m03 = mensaje({ idOrigen: 'm03@empresa.test', recibidoEn: en(0), cuerpo: T_M03, adjuntos: [adj] });
  const p = vista({
    id: 'P-0003', tipo: 'revision_documento', contraparte: 'Gamma Software S.A.',
    mensajes: [m03], hashes: new Set(['aaa']),
  });
  const c = candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C03, adjuntos: [adj] }));
  assert.ok(confianzaDuplicado(c, p) >= UMBRAL_FUSION);
});

test('CA-18: misma contraparte con otro propósito cae en la zona gris', () => {
  const v = confianzaDuplicado(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_M07 })), vistaM01);
  assert.ok(v >= UMBRAL_REVISION && v < UMBRAL_FUSION, `valor ${v}`);
});

test('CA-19: otra contraparte, otro tipo o fuera de ventana dan 0', () => {
  assert.equal(confianzaDuplicado(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_M08 })), vistaM01), 0);
  assert.equal(confianzaDuplicado(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C07 })), vistaM01), 0);
  const lejos = mensaje({ recibidoEn: new Date(Date.parse(en(0)) + 10 * 86_400_000).toISOString(), cuerpo: T_M02 });
  assert.equal(confianzaDuplicado(candidatoDe(lejos), vistaM02), 0);
});

test('CA-19: 72 h exactas cuentan y 72 h + 1 ms no', () => {
  const base = Date.parse(en(0));
  const a = (ms: number) => candidatoDe(mensaje({ recibidoEn: new Date(base + ms).toISOString(), cuerpo: T_M01 }));
  assert.ok(confianzaDuplicado(a(VENTANA_HORAS * 3_600_000), vistaM01) > 0);
  assert.equal(confianzaDuplicado(a(VENTANA_HORAS * 3_600_000 + 1), vistaM01), 0);
  // también hacia atrás
  assert.ok(confianzaDuplicado(a(-VENTANA_HORAS * 3_600_000), vistaM01) > 0);
});

test('CA-19: el tipo desconocido no veta', () => {
  const c = candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C05 }));
  assert.equal(c.tipo, 'desconocido');
  const p = vista({
    id: 'P-0001', contraparte: 'Omega Datos S.A.',
    mensajes: [mensaje({ recibidoEn: en(0), cuerpo: 'NDA con Omega Datos S.A. para evaluar la plataforma' })],
  });
  assert.ok(confianzaDuplicado(c, p) > 0);
});

test('el resultado tiene 3 decimales como máximo y no modifica la vista', () => {
  const m = mensaje({ recibidoEn: en(0), cuerpo: T_M01 });
  const p = vista({ id: 'P-0001', contraparte: 'Acme Logística S.A.', mensajes: [m], hashes: new Set() });
  Object.freeze(m); Object.freeze(p.mensajes); Object.freeze(p.solicitantes); Object.freeze(p);
  const v = confianzaDuplicado(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C01 })), p);
  assert.equal(Math.round(v * 1000) / 1000, v);
  assert.ok(Math.abs(v - 0.633) < 0.002, `valor ${v}`);
});
