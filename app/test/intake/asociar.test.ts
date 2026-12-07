import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enMemoria, mensaje } from './ayudas.ts';
import type { VistaPedido } from './ayudas.ts';
import type { MensajeEntrante } from '../../src/intake/tipos.ts';
import { UMBRAL_FUSION } from '../../src/intake/similitud.ts';
import { asociar } from '../../src/intake/asociar.ts';

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const en = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const vista = (p: Partial<VistaPedido> & { id: string; mensajes: MensajeEntrante[] }): VistaPedido =>
  ({ tipo: 'nda', solicitantes: [L], hashes: new Set(), ...p });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';

const m01 = mensaje({ idOrigen: 'm01@empresa.test', recibidoEn: en(0), cuerpo: T_M01 });
const m02 = mensaje({ idOrigen: 'm02@empresa.test', remitente: MR, recibidoEn: en(0), cuerpo: T_M02 });
const p1 = vista({ id: 'P-0001', mensajes: [m01], contraparte: 'Acme Logística S.A.' });
const p2 = vista({ id: 'P-0002', tipo: 'proveedor', solicitantes: [MR], mensajes: [m02], contraparte: 'Limpiezas Sur S.R.L.' });
const chatP = vista({
  id: 'P-0003', tipo: 'desconocido',
  mensajes: [mensaje({ canal: 'chat', idOrigen: 'chat:c05', cuerpo: 'Tengo que firmar algo' })],
});

test('CA-12: hilo de quien ya es solicitante asocia con confianza 1', () => {
  const m = mensaje({ remitente: L, hiloOrigen: ['m01@empresa.test'], recibidoEn: en(10), cuerpo: 'Plazo: 6 meses' });
  assert.deepEqual(asociar(m, enMemoria([p1])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 });
});

test('CA-12: References con varios ids y chat con hilo asocian por hilo', () => {
  const r = mensaje({ hiloOrigen: ['x@empresa.test', 'm01@empresa.test'], recibidoEn: en(10) });
  assert.deepEqual(asociar(r, enMemoria([p1])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 });
  const c = mensaje({ canal: 'chat', idOrigen: 'chat:c06', hiloOrigen: ['chat:c05'], recibidoEn: en(10) });
  assert.deepEqual(asociar(c, enMemoria([p1, chatP])), { clase: 'existente', pedidoId: 'P-0003', motivo: 'hilo', confianza: 1 });
});

test('CA-14a: el hilo asocia también a quien no es solicitante', () => {
  const m = mensaje({ remitente: A, hiloOrigen: ['m01@empresa.test'], recibidoEn: en(10), cuerpo: 'Hola' });
  assert.deepEqual(asociar(m, enMemoria([p1])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 });
});

test('CA-14a: el hilo gana sobre el ID', () => {
  const m = mensaje({ remitente: MR, asunto: 'P-0002 datos', hiloOrigen: ['m01@empresa.test'], recibidoEn: en(10) });
  assert.deepEqual(asociar(m, enMemoria([p1, p2])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 });
});

test('CA-14a: el hilo gana sobre el duplicado', () => {
  const m = mensaje({ remitente: A, hiloOrigen: ['m01@empresa.test'], recibidoEn: en(10), cuerpo: T_M02 });
  assert.deepEqual(asociar(m, enMemoria([p1, p2])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 });
});

test('CA-14a: hilo en dos pedidos gana el creado antes', () => {
  const m = mensaje({ remitente: A, hiloOrigen: ['m02@empresa.test', 'm01@empresa.test'], recibidoEn: en(10) });
  assert.deepEqual(asociar(m, enMemoria([p1, p2])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'hilo', confianza: 1 });
});

test('CA-13: ID en asunto, en cuerpo y en minúsculas, de un solicitante', () => {
  const esperado = { clase: 'existente', pedidoId: 'P-0002', motivo: 'id_en_asunto', confianza: 1 };
  assert.deepEqual(asociar(mensaje({ remitente: MR, asunto: 'P-0002 datos del NDA', recibidoEn: en(10) }), enMemoria([p1, p2])), esperado);
  assert.deepEqual(asociar(mensaje({ remitente: MR, cuerpo: 'Sobre P-0002: ya está', recibidoEn: en(10) }), enMemoria([p1, p2])), esperado);
  assert.deepEqual(asociar(mensaje({ remitente: MR, asunto: 'p-0002 datos', recibidoEn: en(10) }), enMemoria([p1, p2])), esperado);
});

test('CA-13: ID inexistente se ignora y sigue a duplicado o a nuevo', () => {
  const dup = mensaje({ asunto: 'P-9999', cuerpo: T_C01, recibidoEn: en(60) });
  const r = asociar(dup, enMemoria([p1]));
  assert.equal(r.clase, 'existente');
  assert.equal(r.clase === 'existente' && r.motivo, 'duplicado');
  assert.deepEqual(asociar(mensaje({ asunto: 'P-9999', cuerpo: 'Otra cosa distinta', recibidoEn: en(60) }), enMemoria([p1])), { clase: 'nuevo' });
});

test('CA-14b: ID de un pedido ajeno sin parecido da pedido nuevo exacto', () => {
  const m12 = mensaje({ remitente: A, asunto: 'Consulta P-0001', cuerpo: '¿En qué quedó el pedido?', recibidoEn: en(60) });
  assert.deepEqual(asociar(m12, enMemoria([p1])), { clase: 'nuevo' });
});

test('CA-14b: ID ajeno con texto duplicado sigue a la detección normal', () => {
  const m = mensaje({ remitente: A, asunto: 'P-0001', cuerpo: T_C01, recibidoEn: en(60) });
  const r = asociar(m, enMemoria([p1]));
  assert.ok(r.clase === 'existente' && r.motivo === 'duplicado' && r.confianza >= UMBRAL_FUSION);
});

test('CA-13: con dos IDs gana el del pedido del que es solicitante', () => {
  const m = mensaje({ remitente: MR, cuerpo: 'P-0001 y P-0002', recibidoEn: en(10) });
  assert.deepEqual(asociar(m, enMemoria([p1, p2])), { clase: 'existente', pedidoId: 'P-0002', motivo: 'id_en_asunto', confianza: 1 });
});

test('CA-16: duplicado sobre el umbral fusiona', () => {
  const m = mensaje({ canal: 'chat', cuerpo: T_C01, recibidoEn: en(60) });
  assert.deepEqual(asociar(m, enMemoria([p1])), { clase: 'existente', pedidoId: 'P-0001', motivo: 'duplicado', confianza: 0.633 });
});

test('CA-18: zona gris devuelve nuevo con posible duplicado', () => {
  const m = mensaje({ remitente: D, cuerpo: T_M07, recibidoEn: en(60) });
  assert.deepEqual(asociar(m, enMemoria([p1])), { clase: 'nuevo', posibleDuplicado: { candidato: 'P-0001', confianza: 0.45 } });
});

test('CA-18: con empate gana el pedido creado antes', () => {
  const copia = vista({
    id: 'P-0002', mensajes: [mensaje({ idOrigen: 'otro@empresa.test', recibidoEn: en(0), cuerpo: T_M01 })],
    contraparte: 'Acme Logística S.A.',
  });
  const m = mensaje({ remitente: D, cuerpo: T_M07, recibidoEn: en(60) });
  assert.deepEqual(asociar(m, enMemoria([p1, copia])), { clase: 'nuevo', posibleDuplicado: { candidato: 'P-0001', confianza: 0.45 } });
  assert.deepEqual(asociar(m, enMemoria([copia, p1])), { clase: 'nuevo', posibleDuplicado: { candidato: 'P-0002', confianza: 0.45 } });
});

test('sin pedidos da nuevo y repetir una llamada con ID da lo mismo', () => {
  const m = mensaje({ remitente: MR, asunto: 'P-0002 datos', recibidoEn: en(10) });
  assert.deepEqual(asociar(m, enMemoria([])), { clase: 'nuevo' });
  const a = asociar(m, enMemoria([p1, p2]));
  assert.deepEqual(asociar(m, enMemoria([p1, p2])), a);
  assert.deepEqual(asociar(m, enMemoria([p1, p2])), a);
  assert.equal(a.clase === 'existente' && a.pedidoId, 'P-0002');
});
