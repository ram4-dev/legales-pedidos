import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje } from './ayudas.ts';
import type { Adjunto, MensajeEntrante, ResultadoIntake } from '../../src/intake/tipos.ts';
import { avanzar, procesarBandeja } from '../../src/intake/intake.ts';
import { abrirBaseEnMemoria, formatearId, leerResultado, RepoSqlite } from '../../src/intake/base.ts';

// Una base en memoria vacía, como la que usa procesarBandeja, para probar avanzar por tandas.
function base() {
  const db = abrirBaseEnMemoria();
  return { repo: new RepoSqlite(db), resultado: () => leerResultado(db, ':memory:'), cerrar: () => db.close() };
}

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test', S = 'sofia.paz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const en = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const adj = (sha256: string): Adjunto => ({ nombre: `${sha256}.pdf`, tipoMime: 'application/pdf', sha256, bytes: 1 });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_C02 = 'Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';
const T_C05 = 'Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?';
const T_EPSILON = 'Contrato con proveedor Epsilon Catering S.R.L. para ofrecer catering en eventos internos';

const m01 = (extra: Partial<MensajeEntrante> = {}) =>
  mensaje({ idOrigen: 'm01@empresa.test', recibidoEn: en(0), cuerpo: T_M01, ...extra });

const accionesDe = (r: ResultadoIntake, pedidoId: string) =>
  r.eventos.filter((x) => x.pedidoId === pedidoId).map((x) => x.accion);

test('CA-7: formatearId y entrada vacía', () => {
  assert.equal(formatearId(1), 'P-0001');
  assert.equal(formatearId(12), 'P-0012');
  assert.deepEqual(procesarBandeja([]), {
    pedidos: [], fusiones: [], posiblesDuplicados: [], derivaciones: [], avisos: [], eventos: [],
  });
});

test('CA-7, CA-20: mensaje nuevo crea P-0001 recibido, deriva y no repite adjuntos', () => {
  const r = procesarBandeja([m01({ adjuntos: [adj('x'), adj('x')] })]);
  const p = r.pedidos[0];
  assert.ok(p);
  assert.equal(p.id, 'P-0001');
  assert.equal(p.estado, 'recibido');
  assert.deepEqual(p.solicitantes, [L]);
  assert.deepEqual(p.mensajes, ['m01@empresa.test']);
  assert.equal(p.adjuntos.length, 1);
  assert.deepEqual(r.eventos.map((x) => x.accion), ['pedido_creado', 'derivado_a_triage']);
  assert.deepEqual(r.derivaciones, [{ pedidoId: 'P-0001', tipo: 'nda', en: en(0) }]);
});

test('CA-7: orden cronológico, repetidos ignorados y entrada intacta', () => {
  const tarde = mensaje({ idOrigen: 'b@empresa.test', recibidoEn: en(20), cuerpo: 'Contrato de servicio con Limpiezas Sur S.R.L.' });
  const temprano = mensaje({ idOrigen: 'a@empresa.test', recibidoEn: en(5), cuerpo: T_M01 });
  const entrada = [tarde, temprano];
  const copia = structuredClone(entrada);
  const r = procesarBandeja(entrada);
  assert.deepEqual(entrada, copia);
  assert.deepEqual(r.pedidos.map((p) => [p.id, p.mensajes[0]]), [['P-0001', 'a@empresa.test'], ['P-0002', 'b@empresa.test']]);
  const una = procesarBandeja([temprano]);
  const doble = procesarBandeja([temprano, { ...temprano }]);
  assert.equal(doble.eventos.length, una.eventos.length);
  assert.equal(doble.pedidos.length, 1);
});

test('CA-11: pedido incompleto emite pedido_incompleto y un aviso con claves exactas', () => {
  const r = procesarBandeja([mensaje({
    idOrigen: 'm02@empresa.test', remitente: MR, recibidoEn: en(0),
    cuerpo: 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Para tener las oficinas limpias',
  })]);
  assert.equal(r.pedidos[0]?.estado, 'incompleto');
  const ev = r.eventos.find((x) => x.accion === 'pedido_incompleto');
  assert.deepEqual(ev?.detalle, { campos: ['plazo'] });
  assert.equal(r.avisos.length, 1);
  const aviso = r.avisos[0];
  assert.ok(aviso);
  assert.deepEqual(Object.keys(aviso).sort(), ['canal', 'en', 'faltantes', 'para', 'pedidoId', 'texto']);
  assert.equal(aviso.para, MR);
  assert.equal(aviso.canal, 'correo');
  assert.deepEqual(aviso.faltantes, ['plazo']);
  assert.equal(aviso.en, en(0));
  assert.equal(aviso.texto, 'Pedido P-0001: faltan datos (plazo). Responda en este mismo hilo o incluya P-0001 en el asunto o el texto.');
});

test('CA-12, CA-20: la respuesta en el hilo completa el dato y deriva una sola vez', () => {
  const origen = mensaje({
    idOrigen: 'm02@empresa.test', remitente: L, recibidoEn: en(0),
    cuerpo: 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Para tener las oficinas limpias',
  });
  const resp = mensaje({ idOrigen: 'r1@empresa.test', remitente: L, recibidoEn: en(10), hiloOrigen: ['m02@empresa.test'], cuerpo: 'Plazo: 6 meses' });
  const r = procesarBandeja([origen, resp]);
  assert.equal(r.pedidos.length, 1);
  assert.equal(r.pedidos[0]?.estado, 'recibido');
  const nuevos = r.eventos.filter((x) => x.en === en(10));
  assert.deepEqual(nuevos.map((x) => x.accion), ['mensaje_asociado', 'datos_completados', 'derivado_a_triage']);
  assert.deepEqual(nuevos[0]?.detalle, { idOrigen: 'r1@empresa.test', canal: 'correo', solicitante: L, motivo: 'hilo', confianza: 1 });
  assert.deepEqual(nuevos[1]?.detalle, { idOrigen: 'r1@empresa.test', motivo: 'hilo', campos: ['plazo'] });
  assert.equal(r.derivaciones.length, 1);
});

test('CA-9, CA-15: desconocido, y la respuesta en el hilo lo reclasifica', () => {
  const c05 = mensaje({ canal: 'chat', idOrigen: 'chat:c05', recibidoEn: en(0), cuerpo: T_C05 });
  const inicial = procesarBandeja([c05]);
  assert.equal(inicial.pedidos[0]?.tipo, 'desconocido');
  assert.deepEqual(inicial.pedidos[0]?.faltantes, ['tipo']);
  assert.equal(inicial.avisos.length, 1);

  const resp = mensaje({
    canal: 'chat', idOrigen: 'chat:c06', recibidoEn: en(10), hiloOrigen: ['chat:c05'],
    cuerpo: 'Es un NDA para compartir el modelo de datos',
  });
  const r = procesarBandeja([c05, resp]);
  const p = r.pedidos[0];
  assert.equal(p?.tipo, 'nda');
  assert.equal(p?.estado, 'recibido');
  assert.equal(p?.campos.contraparte, 'Omega Datos S.A.');
  const dc = r.eventos.find((x) => x.accion === 'datos_completados');
  assert.deepEqual(dc?.detalle, { idOrigen: 'chat:c06', motivo: 'hilo', campos: ['tipo', 'proposito'] });
});

test('CA-15: no pisa la contraparte ni cambia un tipo conocido', () => {
  const origen = mensaje({ idOrigen: 'o@empresa.test', recibidoEn: en(0), cuerpo: 'NDA con Acme Logística S.A.' });
  const resp = mensaje({
    idOrigen: 'r@empresa.test', recibidoEn: en(10), hiloOrigen: ['o@empresa.test'],
    cuerpo: 'Contraparte: Beta Transportes S.A.\nContrato de servicio con proveedor',
  });
  const p = procesarBandeja([origen, resp]).pedidos[0];
  assert.equal(p?.campos.contraparte, 'Acme Logística S.A.');
  assert.equal(p?.tipo, 'nda');
});

test('CA-15: aviso solo cuando cambian los faltantes', () => {
  const origen = mensaje({ idOrigen: 'o@empresa.test', remitente: MR, recibidoEn: en(0), cuerpo: T_EPSILON });
  const r1 = mensaje({ idOrigen: 'r1@empresa.test', remitente: MR, recibidoEn: en(10), hiloOrigen: ['o@empresa.test'], cuerpo: 'Plazo: 6 meses' });
  const r2 = mensaje({ idOrigen: 'r2@empresa.test', remitente: MR, recibidoEn: en(20), hiloOrigen: ['o@empresa.test'], cuerpo: 'Gracias, quedo atento' });
  const base = procesarBandeja([origen]);
  assert.deepEqual(base.pedidos[0]?.faltantes, ['objeto_servicio', 'plazo']);
  const r = procesarBandeja([origen, r1, r2]);
  const e1 = r.eventos.filter((x) => x.en === en(10));
  assert.deepEqual(e1.find((x) => x.accion === 'pedido_incompleto')?.detalle, { campos: ['objeto_servicio'] });
  assert.equal(r.avisos.length, 2);
  assert.equal(r.eventos.filter((x) => x.en === en(20)).map((x) => x.accion).join(), 'mensaje_asociado');
});

test('CA-14a, CA-15: quien responde en un hilo ajeno se suma y recibe avisos solo cuando cambian los faltantes', () => {
  const origen = mensaje({ idOrigen: 'o@empresa.test', remitente: MR, recibidoEn: en(0), cuerpo: T_EPSILON });
  const ana = mensaje({ canal: 'chat', idOrigen: 'chat:a', remitente: A, recibidoEn: en(10), hiloOrigen: ['o@empresa.test'], cuerpo: '¿En qué quedó el pedido?' });
  const r = procesarBandeja([origen, ana]);
  assert.equal(r.pedidos.length, 1);
  assert.deepEqual(r.pedidos[0]?.solicitantes, [MR, A]);
  const nuevos = r.eventos.filter((x) => x.en === en(10));
  assert.deepEqual(nuevos.map((x) => x.accion), ['mensaje_asociado', 'solicitante_agregado']);
  assert.deepEqual(nuevos[1]?.detalle, { solicitante: A, motivo: 'hilo', confianza: 1 });
  assert.deepEqual(r.fusiones, [{ pedidoId: 'P-0001', idOrigen: 'chat:a', motivo: 'hilo', confianza: 1 }]);
  assert.equal(r.avisos.length, 1);

  const mar = mensaje({ idOrigen: 'r@empresa.test', remitente: MR, recibidoEn: en(20), hiloOrigen: ['o@empresa.test'], cuerpo: 'Plazo: 6 meses' });
  const r2 = procesarBandeja([origen, ana, mar]);
  assert.deepEqual(r2.eventos.filter((x) => x.en === en(20)).map((x) => x.accion), ['mensaje_asociado', 'datos_completados', 'pedido_incompleto']);
  assert.deepEqual(r2.avisos.slice(1).map((a) => [a.para, a.canal]), [[MR, 'correo'], [A, 'chat']]);
  assert.deepEqual(r2.avisos.slice(1).map((a) => [a.faltantes, a.en]), [[['objeto_servicio'], en(20)], [['objeto_servicio'], en(20)]]);
});

test('CA-14a: el hilo gana sobre un duplicado exacto de otro pedido', () => {
  const p1 = mensaje({ idOrigen: 'm01@empresa.test', remitente: L, recibidoEn: en(0), cuerpo: T_M01 });
  const p2 = mensaje({ idOrigen: 'm02@empresa.test', remitente: MR, recibidoEn: en(1), cuerpo: T_M02 });
  const ana = mensaje({ idOrigen: 'a@empresa.test', remitente: A, recibidoEn: en(10), hiloOrigen: ['m01@empresa.test'], cuerpo: T_M02 });
  const r = procesarBandeja([p1, p2, ana]);
  assert.equal(r.pedidos.length, 2);
  assert.deepEqual(r.pedidos[0]?.solicitantes, [L, A]);
  assert.deepEqual(r.pedidos[1]?.solicitantes, [MR]);
  assert.deepEqual(r.pedidos[1]?.mensajes, ['m02@empresa.test']);
  assert.deepEqual(r.posiblesDuplicados, []);
});

test('CA-14b: un ID ajeno sin parecido crea un pedido desconocido sin sumar a nadie', () => {
  const m12 = mensaje({ idOrigen: 'm12@empresa.test', remitente: A, recibidoEn: en(10), asunto: 'Consulta P-0001', cuerpo: '¿En qué quedó el pedido?' });
  const r = procesarBandeja([m01(), m12]);
  assert.equal(r.pedidos[1]?.id, 'P-0002');
  assert.equal(r.pedidos[1]?.tipo, 'desconocido');
  assert.deepEqual(r.fusiones, []);
  assert.deepEqual(r.pedidos[0]?.solicitantes, [L]);
});

test('CA-14b, CA-17: ID ajeno con texto duplicado se fusiona por duplicado y suma a quien escribe', () => {
  const ana = mensaje({ idOrigen: 'a@empresa.test', remitente: A, recibidoEn: en(10), asunto: 'P-0001', cuerpo: T_C01 });
  const r = procesarBandeja([m01(), ana]);
  assert.equal(r.pedidos.length, 1);
  const f = r.fusiones[0];
  assert.equal(f?.motivo, 'duplicado');
  const ev = r.eventos.find((x) => x.accion === 'solicitante_agregado');
  assert.deepEqual(ev?.detalle, { solicitante: A, motivo: 'duplicado', confianza: f?.confianza });
});

test('CA-16: duplicado del mismo solicitante no crea pedido ni suma solicitante', () => {
  const c01 = mensaje({ canal: 'chat', idOrigen: 'chat:c01', recibidoEn: en(10), cuerpo: T_C01 });
  const r = procesarBandeja([m01(), c01]);
  assert.equal(r.pedidos.length, 1);
  assert.equal(r.fusiones.length, 1);
  assert.equal(r.fusiones[0]?.motivo, 'duplicado');
  assert.deepEqual(r.pedidos[0]?.solicitantes, [L]);
  assert.equal(r.eventos.some((x) => x.accion === 'solicitante_agregado'), false);
});

test('CA-17: duplicado de otra persona la suma justo después de mensaje_asociado', () => {
  const m02 = mensaje({ idOrigen: 'm02@empresa.test', remitente: MR, recibidoEn: en(0), cuerpo: T_M02 });
  const c02 = mensaje({ canal: 'chat', idOrigen: 'chat:c02', remitente: S, recibidoEn: en(10), cuerpo: T_C02 });
  const r = procesarBandeja([m02, c02]);
  assert.deepEqual(r.pedidos[0]?.solicitantes, [MR, S]);
  const acciones = r.eventos.filter((x) => x.en === en(10)).map((x) => x.accion);
  assert.deepEqual(acciones.slice(0, 2), ['mensaje_asociado', 'solicitante_agregado']);
});

test('CA-18: zona gris crea pedido con posible_duplicado y no toca al candidato', () => {
  const m07 = mensaje({ idOrigen: 'm07@empresa.test', remitente: D, recibidoEn: en(10), cuerpo: T_M07 });
  const r = procesarBandeja([m01(), m07]);
  assert.equal(r.pedidos[1]?.id, 'P-0002');
  assert.deepEqual(accionesDe(r, 'P-0002'), ['pedido_creado', 'posible_duplicado', 'derivado_a_triage']);
  assert.deepEqual(r.eventos.find((x) => x.accion === 'posible_duplicado')?.detalle,
    { idOrigen: 'm07@empresa.test', candidato: 'P-0001', confianza: 0.45 });
  assert.deepEqual(r.posiblesDuplicados[0],
    { pedidoId: 'P-0002', candidato: 'P-0001', idOrigen: 'm07@empresa.test', confianza: 0.45 });
  assert.deepEqual(r.pedidos[0]?.solicitantes, [L]);
  assert.equal(r.pedidos[0]?.mensajes.length, 1);
});

test('CA-20: una sola derivación aunque se fusionen más mensajes', () => {
  const c01 = mensaje({ idOrigen: 'c01@empresa.test', recibidoEn: en(10), cuerpo: T_C01 });
  const resp = mensaje({ idOrigen: 'r@empresa.test', recibidoEn: en(20), hiloOrigen: ['m01@empresa.test'], cuerpo: 'Gracias' });
  const r = procesarBandeja([m01(), c01, resp]);
  assert.equal(r.pedidos.length, 1);
  assert.equal(r.fusiones.length, 2);
  assert.equal(r.derivaciones.length, 1);
  assert.equal(r.eventos.filter((x) => x.accion === 'derivado_a_triage').length, 1);
});

test('CA-21: actor, fecha y claves exactas de cada evento en una corrida encadenada', () => {
  const entrada = [
    m01(),
    mensaje({ idOrigen: 'm02@empresa.test', remitente: MR, recibidoEn: en(1), cuerpo: T_EPSILON }),
    mensaje({ idOrigen: 'a@empresa.test', remitente: A, recibidoEn: en(2), hiloOrigen: ['m02@empresa.test'], cuerpo: 'Plazo: 6 meses' }),
    mensaje({ canal: 'chat', idOrigen: 'chat:c01', recibidoEn: en(3), cuerpo: T_C01 }),
    mensaje({ idOrigen: 'm07@empresa.test', remitente: D, recibidoEn: en(4), cuerpo: T_M07 }),
    mensaje({ canal: 'chat', idOrigen: 'chat:c05', remitente: S, recibidoEn: en(5), cuerpo: T_C05 }),
    mensaje({ canal: 'chat', idOrigen: 'chat:c06', remitente: S, recibidoEn: en(6), hiloOrigen: ['chat:c05'], cuerpo: 'Es un NDA para compartir el modelo de datos' }),
    mensaje({ idOrigen: 'm12@empresa.test', remitente: A, recibidoEn: en(7), asunto: 'Consulta P-0001', cuerpo: '¿En qué quedó el pedido?' }),
    mensaje({ idOrigen: 'x@empresa.test', remitente: A, recibidoEn: en(8), asunto: 'P-0001', cuerpo: T_C01 }),
  ];
  const r = procesarBandeja(entrada);
  const fechas = new Set(entrada.map((x) => x.recibidoEn));
  const claves: Record<string, string[]> = {
    pedido_creado: ['canal', 'idOrigen', 'solicitante', 'tipo'],
    posible_duplicado: ['candidato', 'confianza', 'idOrigen'],
    pedido_incompleto: ['campos'],
    derivado_a_triage: ['tipo'],
    mensaje_asociado: ['canal', 'confianza', 'idOrigen', 'motivo', 'solicitante'],
    solicitante_agregado: ['confianza', 'motivo', 'solicitante'],
    datos_completados: ['campos', 'idOrigen', 'motivo'],
  };
  const vistas = new Set<string>();
  for (const ev of r.eventos) {
    vistas.add(ev.accion);
    assert.equal(ev.actor, 'intake');
    assert.ok(fechas.has(ev.en));
    assert.deepEqual(Object.keys(ev.detalle).sort(), claves[ev.accion]);
    for (const v of Object.values(ev.detalle)) assert.notEqual(v, undefined);
  }
  assert.deepEqual([...vistas].sort(), Object.keys(claves).sort());
  assert.ok(r.avisos.length > 0);
  for (const a of r.avisos) assert.deepEqual(Object.keys(a).sort(), ['canal', 'en', 'faltantes', 'para', 'pedidoId', 'texto']);
});

test('CA-S6: avanzar devuelve un paso por mensaje en orden cronológico, con pedidoId o ya_procesado', () => {
  const tarde = mensaje({ idOrigen: 'b@empresa.test', recibidoEn: en(20), cuerpo: 'Contrato de servicio con Limpiezas Sur S.R.L.' });
  const temprano = mensaje({ idOrigen: 'a@empresa.test', recibidoEn: en(5), cuerpo: T_M01 });
  const b = base();
  const pasos = avanzar(b.repo, [tarde, temprano, { ...temprano }]);
  b.cerrar();
  assert.deepEqual(
    pasos.map((p) => (p.clase === 'procesado' ? [p.clase, p.idOrigen, p.pedidoId] : [p.clase, p.idOrigen])),
    [['procesado', 'a@empresa.test', 'P-0001'], ['ya_procesado', 'a@empresa.test'], ['procesado', 'b@empresa.test', 'P-0002']],
  );
});

test('CA-S8: una tanda sobre una base con datos continúa la numeración y no vuelve a derivar', () => {
  const b = base();
  avanzar(b.repo, [m01()]);
  assert.equal(b.resultado().derivaciones.length, 1);
  const otro = mensaje({ idOrigen: 'b@empresa.test', recibidoEn: en(20), cuerpo: T_M02 });
  const resp = mensaje({ idOrigen: 'r@empresa.test', remitente: MR, recibidoEn: en(30), hiloOrigen: ['m01@empresa.test'], cuerpo: 'Gracias' });
  const pasos = avanzar(b.repo, [otro, resp]);
  assert.equal(pasos[0]?.clase === 'procesado' && pasos[0].pedidoId, 'P-0002');
  assert.equal(pasos[1]?.clase === 'procesado' && pasos[1].pedidoId, 'P-0001');
  const r = b.resultado();
  assert.deepEqual(r.derivaciones.map((d) => d.pedidoId).sort(), ['P-0001', 'P-0002']);
  assert.equal(r.derivaciones.filter((d) => d.pedidoId === 'P-0001').length, 1);
  b.cerrar();
});

test('una tanda partida en dos da lo mismo que una sola, si llegan en orden', () => {
  const todos = [
    m01(),
    mensaje({ idOrigen: 'b@empresa.test', recibidoEn: en(20), cuerpo: T_M02 }),
    mensaje({ idOrigen: 'c@empresa.test', remitente: MR, canal: 'chat', recibidoEn: en(30), cuerpo: T_C01 }),
    mensaje({ idOrigen: 'd@empresa.test', remitente: S, recibidoEn: en(40), cuerpo: T_C02 }),
  ];
  const b = base();
  avanzar(b.repo, todos.slice(0, 2));
  avanzar(b.repo, todos.slice(2));
  assert.equal(JSON.stringify(b.resultado()), JSON.stringify(procesarBandeja(todos)));
  b.cerrar();
});

test('CA-S16: procesarBandeja no modifica la entrada y dos corridas dan lo mismo', () => {
  const entrada = Object.freeze([
    Object.freeze(mensaje({ idOrigen: 'b@empresa.test', recibidoEn: en(20), cuerpo: T_M02 })),
    Object.freeze(m01()),
    Object.freeze(mensaje({ idOrigen: 'c@empresa.test', remitente: MR, canal: 'chat', recibidoEn: en(30), cuerpo: T_C01 })),
  ]);
  assert.equal(JSON.stringify(procesarBandeja(entrada)), JSON.stringify(procesarBandeja(entrada)));
});
