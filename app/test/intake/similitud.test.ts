import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje, parecidoDe } from './ayudas.ts';
import type { VistaPedido } from './ayudas.ts';
import type { MensajeEntrante } from '../../src/intake/tipos.ts';
import {
  PESO_CONTRAPARTE, UMBRAL_FUSION, UMBRAL_REVISION, candidatoDe, confianzaDuplicado, cotaConfianza, jaccard,
} from '../../src/intake/similitud.ts';
import type { Candidato } from '../../src/intake/similitud.ts';

// La confianza contra un pedido armado a mano, con el mismo Jaccard y adjunto que devuelve la base.
const confianza = (c: Candidato, v: VistaPedido): number => {
  const x = parecidoDe(c, v);
  return confianzaDuplicado(c, v.contraparte === undefined ? { tipo: v.tipo } : { tipo: v.tipo, contraparte: v.contraparte }, x.jaccard, x.adjunto);
};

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
  const sin = candidatoDe(mensaje({ cuerpo: 'hola', adjuntos: [adj] }));
  assert.equal('contraparte' in sin, false);
  assert.deepEqual([...sin.hashes], ['aaa']);
});

test('CA-16: chat que repite el correo del mismo NDA supera el umbral de fusión', () => {
  const c = candidatoDe(mensaje({ canal: 'chat', recibidoEn: en(60), cuerpo: T_C01 }));
  assert.ok(confianza(c, vistaM01) >= UMBRAL_FUSION);
});

test('CA-17: contrato de servicio repetido por otra persona supera el umbral de fusión', () => {
  const c = candidatoDe(mensaje({ remitente: 'sofia.paz@empresa.test', recibidoEn: en(60), cuerpo: T_C02 }));
  assert.ok(confianza(c, vistaM02) >= UMBRAL_FUSION);
});

test('CA-16: mismo PDF y misma contraparte supera el umbral de fusión', () => {
  const m03 = mensaje({ idOrigen: 'm03@empresa.test', recibidoEn: en(0), cuerpo: T_M03, adjuntos: [adj] });
  const p = vista({
    id: 'P-0003', tipo: 'revision_documento', contraparte: 'Gamma Software S.A.',
    mensajes: [m03], hashes: new Set(['aaa']),
  });
  const c = candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C03, adjuntos: [adj] }));
  assert.ok(confianza(c, p) >= UMBRAL_FUSION);
});

test('CA-18: misma contraparte con otro propósito cae en la zona gris', () => {
  const v = confianza(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_M07 })), vistaM01);
  assert.ok(v >= UMBRAL_REVISION && v < UMBRAL_FUSION, `valor ${v}`);
});

test('CA-19: otra contraparte u otro tipo dan 0', () => {
  assert.equal(confianza(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_M08 })), vistaM01), 0);
  assert.equal(confianza(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C07 })), vistaM01), 0);
});

test('la fecha no importa: el mismo pedido diez días o un año antes o después da la misma confianza', () => {
  const base = Date.parse(en(0));
  const a = (ms: number) => candidatoDe(mensaje({ recibidoEn: new Date(base + ms).toISOString(), cuerpo: T_M02 }));
  const cerca = confianza(a(60_000), vistaM02);
  assert.ok(cerca >= UMBRAL_FUSION);
  for (const ms of [10 * 86_400_000, 365 * 86_400_000, -365 * 86_400_000]) assert.equal(confianza(a(ms), vistaM02), cerca);
});

test('sin palabras ni adjunto en común no se llega a la revisión: la base puede descartar esos pedidos', () => {
  assert.ok(PESO_CONTRAPARTE < UMBRAL_REVISION);
  assert.ok(cotaConfianza(0, false) < UMBRAL_REVISION);
});

test('cotaConfianza nunca es menor que la confianza real', () => {
  for (const [c, v] of [[candidatoDe(mensaje({ cuerpo: T_C01 })), vistaM01], [candidatoDe(mensaje({ cuerpo: T_M07 })), vistaM01], [candidatoDe(mensaje({ cuerpo: T_C02 })), vistaM02]] as const) {
    const x = parecidoDe(c, v);
    assert.ok(cotaConfianza(x.jaccard, x.adjunto) >= confianza(c, v));
  }
});

test('CA-19: el tipo desconocido no veta', () => {
  const c = candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C05 }));
  assert.equal(c.tipo, 'desconocido');
  const p = vista({
    id: 'P-0001', contraparte: 'Omega Datos S.A.',
    mensajes: [mensaje({ recibidoEn: en(0), cuerpo: 'NDA con Omega Datos S.A. para evaluar la plataforma' })],
  });
  assert.ok(confianza(c, p) > 0);
});

test('el resultado tiene 3 decimales como máximo y no modifica la vista', () => {
  const m = mensaje({ recibidoEn: en(0), cuerpo: T_M01 });
  const p = vista({ id: 'P-0001', contraparte: 'Acme Logística S.A.', mensajes: [m], hashes: new Set() });
  Object.freeze(m); Object.freeze(p.mensajes); Object.freeze(p.solicitantes); Object.freeze(p);
  const v = confianza(candidatoDe(mensaje({ recibidoEn: en(60), cuerpo: T_C01 })), p);
  assert.equal(Math.round(v * 1000) / 1000, v);
  assert.ok(Math.abs(v - 0.633) < 0.002, `valor ${v}`);
});
