import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CLAVES_CONTENIDO, CLAVES_HECHO_INTAKE } from '../../src/contrato/hechos.ts';
import type { FuenteHechos, HechoIntake } from '../../src/contrato/hechos.ts';
import { ACCIONES_INTAKE, NOMBRES_CAMPO } from '../../src/contrato/vocabulario.ts';
import { SRC_INTAKE } from './rutas-de-prueba.ts';
import { aHecho } from '../../src/intake/hechos.ts';
import { BaseIncompatible } from '../../src/intake/base.ts';
import { abrirStore } from '../../src/intake/store.ts';
import type { Store } from '../../src/intake/store.ts';
import type { EventoAuditoria, MensajeEntrante } from '../../src/intake/tipos.ts';
import { mensaje } from './ayudas.ts';

const en = (min: number): string => new Date(Date.UTC(2026, 10, 16, 13, min)).toISOString();
const ANA = 'ana.torres@empresa.test';

// Un NDA incompleto que se completa por hilo y suma a una segunda persona.
function tanda1(): MensajeEntrante[] {
  return [mensaje({ idOrigen: 'o@empresa.test', recibidoEn: en(0), cuerpo: 'NDA con Acme Logística S.A.' })];
}
function tanda2(): MensajeEntrante[] {
  return [
    mensaje({ idOrigen: 'r@empresa.test', recibidoEn: en(10), hiloOrigen: ['o@empresa.test'], cuerpo: 'Propósito: compartir el modelo de datos' }),
    mensaje({ idOrigen: 'a@empresa.test', remitente: ANA, recibidoEn: en(20), hiloOrigen: ['o@empresa.test'], cuerpo: '¿En qué quedó el pedido?' }),
  ];
}

function storeConDatos(): Store {
  const s = abrirStore(':memory:');
  s.procesarNuevos({ mensajes: tanda1() });
  return s;
}

test('CA-C12: con la base vacía, leerDesde(null) devuelve ok sin hechos y cursor null', async () => {
  const s = abrirStore(':memory:');
  assert.deepEqual(await s.leerDesde(null), { clase: 'ok', hechos: [], cursor: null });
  s.cerrar();
});

test('CA-C12: leerDesde(null) devuelve un hecho por evento, en orden, con cursor = id del último', async () => {
  const s = storeConDatos();
  s.procesarNuevos({ mensajes: tanda2() });
  const eventos = s.leerResultado().eventos;
  const r = await s.leerDesde(null);
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  assert.ok(eventos.length >= 5);
  assert.equal(r.hechos.length, eventos.length);
  r.hechos.forEach((h, i) => {
    assert.equal(h.id, `intake:${i + 1}`);
    assert.equal(h.accion, eventos[i]?.accion);
    assert.equal(h.pedidoId, eventos[i]?.pedidoId);
    assert.equal(h.en, eventos[i]?.en);
    assert.equal(h.origen, 'intake');
  });
  assert.equal(r.cursor, `intake:${eventos.length}`);
  s.cerrar();
});

const TABLAS = ['mensajes', 'mensaje_palabras', 'pedidos', 'pedido_adjuntos', 'fusiones', 'posibles_duplicados', 'derivaciones', 'avisos', 'eventos', 'errores_lectura', 'cursores'];
const tmp = mkdtempSync(join(tmpdir(), 'hechos-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function volcado(ruta: string): { tablas: string; version: unknown } {
  const db = new DatabaseSync(ruta);
  try {
    return {
      tablas: JSON.stringify(TABLAS.map((t) => db.prepare(`SELECT * FROM ${t}`).all())),
      version: db.prepare('PRAGMA user_version').get()?.['user_version'],
    };
  } finally {
    db.close();
  }
}

test('CA-C12: leerDesde no escribe en la base y user_version sigue en 2', async () => {
  const ruta = join(tmp, 'sin-escribir.sqlite');
  const s = abrirStore(ruta);
  s.procesarNuevos({ mensajes: [...tanda1(), ...tanda2()] });
  const antes = volcado(ruta);
  assert.equal(antes.version, 2);
  await s.leerDesde(null);
  await s.leerDesde('intake:2');
  await s.leerDesde('intake:999');
  const despues = volcado(ruta);
  s.cerrar();
  assert.deepEqual(despues, antes);
  assert.equal(despues.version, 2);
});

test('CA-C12: el Store cumple FuenteHechos<HechoIntake> (typecheck)', () => {
  const s = abrirStore(':memory:');
  const fuente: FuenteHechos<HechoIntake> = s;
  assert.equal(typeof fuente.leerDesde, 'function');
  s.cerrar();
});

test('CA-C13: leer desde el último cursor devuelve solo lo nuevo', async () => {
  const s = storeConDatos();
  const primera = await s.leerDesde(null);
  assert.equal(primera.clase, 'ok');
  if (primera.clase !== 'ok') return;
  assert.ok(primera.cursor !== null);
  s.procesarNuevos({ mensajes: tanda2() });
  const segunda = await s.leerDesde(primera.cursor);
  assert.equal(segunda.clase, 'ok');
  if (segunda.clase !== 'ok') return;
  const todo = await s.leerDesde(null);
  assert.equal(todo.clase, 'ok');
  if (todo.clase !== 'ok') return;
  assert.ok(segunda.hechos.length > 0);
  assert.deepEqual(segunda.hechos, todo.hechos.slice(primera.hechos.length));
  assert.equal(segunda.cursor, todo.cursor);
  assert.deepEqual(segunda.hechos.map((h) => h.accion).slice(0, 2), ['mensaje_asociado', 'datos_completados']);
  s.cerrar();
});

test('CA-C13: sin novedades devuelve hechos vacíos y el mismo cursor, y leer no consume', async () => {
  const s = storeConDatos();
  const primera = await s.leerDesde(null);
  assert.equal(primera.clase, 'ok');
  if (primera.clase !== 'ok') return;
  const c = primera.cursor;
  assert.ok(c !== null);
  assert.deepEqual(await s.leerDesde(c), { clase: 'ok', hechos: [], cursor: c });
  assert.deepEqual(await s.leerDesde(c), { clase: 'ok', hechos: [], cursor: c });
  assert.deepEqual(await s.leerDesde(null), primera);
  assert.deepEqual(await s.leerDesde(null), primera);
  s.cerrar();
});

test('CA-C14: un cursor mal formado, de otro origen o posterior al último da cursor_invalido sin rechazar', async () => {
  const s = storeConDatos();
  const n = s.leerResultado().eventos.length;
  for (const c of ['intake:abc', '', 'intake:0', 'gestor:1', 'permisos:1', 'intake:999', `intake:${n + 1}`]) {
    assert.deepEqual(await s.leerDesde(c), { clase: 'cursor_invalido' }, c);
  }
  assert.equal((await s.leerDesde(`intake:${n}`)).clase, 'ok');
  s.cerrar();
});

test('CA-C15: los hechos no contienen asunto, cuerpo, valores de campos ni nombres de adjuntos', async () => {
  const adjunto = { nombre: 'TRAMPA_ADJUNTO_k5.pdf', tipoMime: 'application/pdf', sha256: 'a'.repeat(64), bytes: 10 };
  const s = abrirStore(':memory:');
  s.procesarNuevos({
    mensajes: [
      mensaje({
        idOrigen: 'trampa-o@empresa.test', recibidoEn: en(0), asunto: 'TRAMPA_ASUNTO_k1', adjuntos: [adjunto],
        cuerpo: 'NDA\nTRAMPA_CUERPO_k2\nContraparte: TRAMPA_CONTRAPARTE_k3 S.A.',
      }),
      mensaje({
        idOrigen: 'trampa-r@empresa.test', recibidoEn: en(10), hiloOrigen: ['trampa-o@empresa.test'],
        cuerpo: 'Propósito: TRAMPA_PROPOSITO_k4\nObjeto: TRAMPA_OBJETO_k6\nPlazo: TRAMPA_PLAZO_k7',
      }),
      mensaje({ idOrigen: 'trampa-a@empresa.test', remitente: ANA, recibidoEn: en(20), hiloOrigen: ['trampa-o@empresa.test'], cuerpo: 'TRAMPA_CUERPO_k8' }),
    ],
  });
  const r = await s.leerDesde(null);
  s.cerrar();
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  const acciones = new Set(r.hechos.map((h) => h.accion));
  for (const a of ['pedido_creado', 'pedido_incompleto', 'mensaje_asociado', 'datos_completados', 'solicitante_agregado', 'derivado_a_triage']) {
    assert.ok(acciones.has(a as HechoIntake['accion']), `la escena no produjo ${a}`);
  }
  const json = JSON.stringify(r.hechos);
  assert.doesNotMatch(json, /TRAMPA/);
  assert.doesNotMatch(json, /trampa-[ora]@empresa\.test/);
  for (const h of r.hechos) {
    for (const clave of CLAVES_CONTENIDO) assert.equal(clave in h, false, `${h.accion} tiene ${clave}`);
  }
});

test('CA-C15: cada hecho tiene exactamente las claves de su acción y faltan/completados son nombres de campo', async () => {
  const s = storeConDatos();
  s.procesarNuevos({ mensajes: tanda2() });
  const r = await s.leerDesde(null);
  s.cerrar();
  assert.equal(r.clase, 'ok');
  if (r.clase !== 'ok') return;
  for (const h of r.hechos) {
    assert.deepEqual(Object.keys(h).sort(), [...CLAVES_HECHO_INTAKE[h.accion]].sort(), h.accion);
    if (h.accion === 'pedido_incompleto') {
      assert.deepEqual(h.faltan, ['proposito']);
      for (const f of h.faltan) assert.ok((NOMBRES_CAMPO as readonly string[]).includes(f));
    }
    if (h.accion === 'datos_completados') {
      assert.deepEqual(h.completados, ['proposito']);
      for (const f of h.completados) assert.ok((NOMBRES_CAMPO as readonly string[]).includes(f));
    }
  }
});

test('CA-C16: aHecho mapea las 7 acciones con los datos de su evento', () => {
  const ev = (accion: EventoAuditoria['accion'], detalle: EventoAuditoria['detalle']): EventoAuditoria =>
    ({ en: en(0), actor: 'intake', pedidoId: 'P-0001', accion, detalle });
  const base = { origen: 'intake', en: en(0), pedidoId: 'P-0001' } as const;
  const campos = ['contraparte', 'plazo'] as const;
  const casos: readonly [number, EventoAuditoria, HechoIntake][] = [
    [1, ev('pedido_creado', { idOrigen: 'x', canal: 'chat', tipo: 'nda', solicitante: 'laura.gomez@empresa.test' }),
      { ...base, id: 'intake:1', accion: 'pedido_creado', canal: 'chat', tipo: 'nda', solicitante: 'laura.gomez@empresa.test' }],
    [2, ev('mensaje_asociado', { idOrigen: 'x', canal: 'correo', solicitante: 'ana@empresa.test', motivo: 'hilo', confianza: 1 }),
      { ...base, id: 'intake:2', accion: 'mensaje_asociado', canal: 'correo', solicitante: 'ana@empresa.test', motivo: 'hilo', confianza: 1 }],
    [3, ev('solicitante_agregado', { solicitante: 'ana.torres@empresa.test', motivo: 'id_en_asunto', confianza: 0.9 }),
      { ...base, id: 'intake:3', accion: 'solicitante_agregado', solicitante: 'ana.torres@empresa.test', motivo: 'id_en_asunto', confianza: 0.9 }],
    [4, ev('pedido_incompleto', { campos: [...campos] }),
      { ...base, id: 'intake:4', accion: 'pedido_incompleto', faltan: ['contraparte', 'plazo'] }],
    [5, ev('datos_completados', { idOrigen: 'x', motivo: 'duplicado', campos: [...campos] }),
      { ...base, id: 'intake:5', accion: 'datos_completados', motivo: 'duplicado', completados: ['contraparte', 'plazo'] }],
    [6, ev('derivado_a_triage', { tipo: 'proveedor' }),
      { ...base, id: 'intake:6', accion: 'derivado_a_triage', tipo: 'proveedor' }],
    [7, ev('posible_duplicado', { idOrigen: 'x', candidato: 'P-0002', confianza: 0.6 }),
      { ...base, id: 'intake:7', accion: 'posible_duplicado', candidato: 'P-0002', confianza: 0.6 }],
  ];
  assert.deepEqual(new Set(casos.map(([, e]) => e.accion)), new Set(ACCIONES_INTAKE));
  for (const [orden, evento, esperado] of casos) assert.deepEqual(aHecho(orden, evento, ':memory:'), esperado, evento.accion);
  // faltan y completados son copias, no el array del evento
  const origen = ev('pedido_incompleto', { campos: ['plazo'] });
  const h = aHecho(1, origen, ':memory:');
  assert.equal(h.accion === 'pedido_incompleto' && h.faltan !== origen.detalle.campos, true);
});

test('CA-C17: un evento sin campo obligatorio, con acción desconocida o JSON ilegible rechaza con BaseIncompatible sin contenido en el mensaje', async () => {
  const filas: readonly string[] = [
    JSON.stringify({ en: en(0), actor: 'intake', pedidoId: 'P-0001', accion: 'pedido_creado', detalle: { tipo: 'nda', solicitante: 'SECRETO_s1' } }),
    JSON.stringify({ en: en(0), actor: 'intake', pedidoId: 'P-0001', accion: 'accion_rara', detalle: { cuerpo: 'SECRETO_s2' } }),
    '{"cuerpo": "SECRETO_s3"',
    JSON.stringify({ en: en(0), actor: 'intake', pedidoId: 'P-0001', accion: 'derivado_a_triage', detalle: { tipo: 'desconocido', cuerpo: 'SECRETO_s4' } }),
    JSON.stringify({ en: 7, actor: 'intake', pedidoId: 'P-0001', accion: 'pedido_incompleto', detalle: { campos: ['plazo'], cuerpo: 'SECRETO_s5' } }),
    JSON.stringify({ en: en(0), actor: 'intake', pedidoId: 'P-0001', accion: 'pedido_incompleto', detalle: { campos: ['SECRETO_s6'] } }),
    'null',
  ];
  let n = 0;
  for (const fila of filas) {
    n += 1;
    const ruta = join(tmp, `corrupta-${n}.sqlite`);
    abrirStore(ruta).cerrar();
    const db = new DatabaseSync(ruta);
    db.prepare('INSERT INTO eventos (json) VALUES (?)').run(fila);
    db.close();
    const s = abrirStore(ruta);
    await assert.rejects(s.leerDesde(null), (err: unknown) => {
      assert.ok(err instanceof BaseIncompatible);
      assert.doesNotMatch(err.message, /SECRETO/);
      assert.match(err.message, /eventos/);
      return true;
    }, fila);
    s.cerrar();
  }
});

test('CA-C17: una fila con pedidoId, candidato, en o solicitante que no tienen la forma esperada rechaza con BaseIncompatible', async () => {
  const ok = { en: en(0), actor: 'intake', pedidoId: 'P-0001' };
  const filas: readonly string[] = [
    JSON.stringify({ ...ok, pedidoId: 'SECRETO_p1 texto libre', accion: 'derivado_a_triage', detalle: { tipo: 'nda' } }),
    JSON.stringify({ ...ok, accion: 'posible_duplicado', detalle: { candidato: 'SECRETO_p2 con espacios', confianza: 0.5 } }),
    JSON.stringify({ ...ok, en: 'SECRETO_p3 ayer a la tarde', accion: 'derivado_a_triage', detalle: { tipo: 'nda' } }),
    JSON.stringify({ ...ok, accion: 'pedido_creado', detalle: { canal: 'chat', tipo: 'nda', solicitante: 'SECRETO p4 sin arroba' } }),
    JSON.stringify({ ...ok, accion: 'solicitante_agregado', detalle: { solicitante: ' secreto_p5@empresa.test ', motivo: 'hilo', confianza: 1 } }),
  ];
  let n = 0;
  for (const fila of filas) {
    n += 1;
    const ruta = join(tmp, `manipulada-${n}.sqlite`);
    abrirStore(ruta).cerrar();
    const db = new DatabaseSync(ruta);
    db.prepare('INSERT INTO eventos (json) VALUES (?)').run(fila);
    db.close();
    const s = abrirStore(ruta);
    await assert.rejects(s.leerDesde(null), (err: unknown) => {
      assert.ok(err instanceof BaseIncompatible);
      assert.doesNotMatch(err.message, /SECRETO/);
      return true;
    }, fila);
    s.cerrar();
  }
});

test('CA-C17: los eventos que el Intake puede escribir (remitente con espacios internos, año extendido) se leen sin rechazar', async () => {
  const ruta = join(tmp, 'legitima.sqlite');
  abrirStore(ruta).cerrar();
  const db = new DatabaseSync(ruta);
  const fila = (e: object): void => { db.prepare('INSERT INTO eventos (json) VALUES (?)').run(JSON.stringify(e)); };
  fila({ en: en(0), actor: 'intake', pedidoId: 'P-0001', accion: 'pedido_creado', detalle: { canal: 'chat', tipo: 'nda', solicitante: 'ana perez@empresa.test' } });
  fila({ en: new Date(Date.UTC(10000, 0, 1)).toISOString(), actor: 'intake', pedidoId: 'P-0001', accion: 'solicitante_agregado', detalle: { solicitante: 'beto@', motivo: 'hilo', confianza: 1 } });
  db.close();
  const s = abrirStore(ruta);
  const r = await s.leerDesde(null);
  s.cerrar();
  assert.equal(r.clase, 'ok');
  assert.equal(r.clase === 'ok' ? r.hechos.length : -1, 2);
});

test('CA-C5: src/hechos.ts no contiene any ni TODO', () => {
  const src = readFileSync(join(SRC_INTAKE, 'hechos.ts'), 'utf8');
  assert.doesNotMatch(src, /\bany\b/);
  assert.doesNotMatch(src, /TODO/);
});
