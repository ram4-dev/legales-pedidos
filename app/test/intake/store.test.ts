import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { mensaje } from './ayudas.ts';
import { TEST_INTAKE } from './rutas-de-prueba.ts';
import type { MensajeEntrante, Pedido } from '../../src/intake/tipos.ts';
import { procesarBandeja } from '../../src/intake/intake.ts';
import {
  abrirStore, BaseIncompatible, resolverRutaBase, RutaBaseInvalida, VARIABLE_BASE,
} from '../../src/intake/store.ts';

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test';
const M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const en = (h: number, min = 0) => new Date(Date.UTC(2026, 10, 16, h, min)).toISOString();

const raizTmp = mkdtempSync(join(tmpdir(), 'store-'));
after(() => rmSync(raizTmp, { recursive: true, force: true }));
let n = 0;
const nueva = () => join(raizTmp, `base-${(n += 1)}.sqlite`);

const m01 = (extra: Partial<MensajeEntrante> = {}) =>
  mensaje({ idOrigen: 'nda-acme@empresa.test', remitente: L, recibidoEn: en(13), cuerpo: M01, ...extra });
const m02 = (extra: Partial<MensajeEntrante> = {}) =>
  mensaje({ remitente: L, recibidoEn: en(13, 30), cuerpo: M02, ...extra });

const TABLAS = ['mensajes', 'mensaje_palabras', 'pedidos', 'pedido_adjuntos', 'fusiones', 'posibles_duplicados', 'derivaciones', 'eventos', 'errores_lectura', 'cursores'];

function volcado(ruta: string): string {
  const db = new DatabaseSync(ruta);
  try {
    return JSON.stringify(TABLAS.map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  } finally {
    db.close();
  }
}

test('CA-S1: resolverRutaBase usa el argumento, después INTAKE_BASE, y sin ruta, vacía o :memory: lanza RutaBaseInvalida', () => {
  assert.equal(resolverRutaBase('/x/a.sqlite', { [VARIABLE_BASE]: '/x/b.sqlite' }), '/x/a.sqlite');
  assert.equal(resolverRutaBase(undefined, { [VARIABLE_BASE]: '/x/b.sqlite' }), '/x/b.sqlite');
  assert.throws(() => resolverRutaBase(undefined, {}), (e: Error) => e instanceof RutaBaseInvalida && e.message.includes('INTAKE_BASE'));
  assert.throws(() => resolverRutaBase(undefined, { [VARIABLE_BASE]: '' }), RutaBaseInvalida);
  assert.throws(() => resolverRutaBase('', {}), RutaBaseInvalida);
  assert.throws(() => resolverRutaBase(':memory:', {}), RutaBaseInvalida);
  assert.throws(() => resolverRutaBase(undefined, { [VARIABLE_BASE]: ':memory:' }), RutaBaseInvalida);
});

test('CA-S2: abrirStore rechaza rutas dentro del repo (también por enlace) o con carpeta inexistente, sin crear el archivo', () => {
  const enlace = join(raizTmp, 'enlace-test');
  assert.ok(existsSync(TEST_INTAKE));
  symlinkSync(TEST_INTAKE, enlace);
  const casos = [
    join(TEST_INTAKE, '..', 'estado.sqlite'),
    join(fileURLToPath(new URL('../../../', import.meta.url)), 'estado-raiz.sqlite'),
    join(enlace, 'b.sqlite'),
    join(raizTmp, 'no-existe', 'b.sqlite'),
  ];
  for (const ruta of casos) {
    assert.throws(() => abrirStore(ruta), RutaBaseInvalida, ruta);
    assert.equal(existsSync(ruta), false, ruta);
  }
});

test('CA-S2: un enlace simbólico colgante hacia el repo se rechaza sin crear el archivo de destino', () => {
  const destino = join(TEST_INTAKE, '..', `colgante-${process.pid}.sqlite`);
  const dir = mkdtempSync(join(raizTmp, 'colgante-'));
  const enlace = join(dir, 'base.sqlite');
  symlinkSync(destino, enlace);
  try {
    assert.throws(() => abrirStore(enlace), RutaBaseInvalida);
    assert.equal(existsSync(destino), false);
  } finally {
    rmSync(destino, { force: true });
  }
});

test('CA-S2: una ruta relativa se resuelve contra el cwd', () => {
  const tmp = mkdtempSync(join(raizTmp, 'cwd-'));
  const antes = process.cwd();
  process.chdir(tmp);
  try {
    const s = abrirStore('rel.sqlite');
    s.cerrar();
  } finally {
    process.chdir(antes);
  }
  assert.ok(existsSync(join(tmp, 'rel.sqlite')));
});

test('CA-S3: base nueva con modo 0600, user_version 3 y las 10 tablas; reabrir conserva resultado, errores y cursores', () => {
  const ruta = nueva();
  const s = abrirStore(ruta);
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  const otra = new DatabaseSync(ruta);
  assert.equal(otra.prepare('PRAGMA user_version').get()?.['user_version'], 3);
  const nombres = otra.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map((f) => f['name']).sort();
  otra.close();
  assert.deepEqual(nombres, [...TABLAS].sort());
  assert.equal(JSON.stringify(s.leerResultado()), JSON.stringify(procesarBandeja([])));
  assert.deepEqual(s.leerErroresLectura(), []);
  assert.equal(s.leerCursor('gmail'), null);

  s.procesarNuevos({
    mensajes: [m01(), m02({ idOrigen: 'm02@empresa.test' })],
    errores: [{ archivo: 'chat/c08.json', motivo: 'autor_desconocido' }],
    cursores: { gmail: 'h1' },
  });
  const resultado = JSON.stringify(s.leerResultado());
  assert.equal(JSON.parse(resultado).pedidos.length, 2);
  s.cerrar();

  const r = abrirStore(ruta);
  try {
    assert.equal(JSON.stringify(r.leerResultado()), resultado);
    assert.deepEqual(r.leerErroresLectura(), [{ archivo: 'chat/c08.json', motivo: 'autor_desconocido' }]);
    assert.equal(r.leerCursor('gmail'), 'h1');
  } finally {
    r.cerrar();
  }
});

test('CA-S4: user_version desconocida, tablas ajenas o archivo que no es SQLite lanzan BaseIncompatible sin modificar el archivo', () => {
  const version = nueva();
  let db = new DatabaseSync(version);
  db.exec('PRAGMA user_version = 99');
  db.close();
  const ajena = nueva();
  db = new DatabaseSync(ajena);
  db.exec('CREATE TABLE otra(x)');
  db.close();
  const plano = nueva();
  writeFileSync(plano, 'esto no es una base sqlite, es texto plano\n'.repeat(10));
  for (const ruta of [version, ajena, plano]) {
    const antes = readFileSync(ruta);
    assert.throws(() => abrirStore(ruta), BaseIncompatible, ruta);
    assert.deepEqual(readFileSync(ruta), antes, ruta);
  }
});

test('CA-S4: pedidos con IDs no contiguos lanzan BaseIncompatible al procesar y la base no cambia', () => {
  const ruta = nueva();
  const s = abrirStore(ruta);
  try {
    s.procesarNuevos({ mensajes: [m01(), m02()] });
    const otra = new DatabaseSync(ruta);
    otra.exec("UPDATE pedidos SET id = 'P-0009' WHERE id = 'P-0002'");
    otra.close();
    const antes = volcado(ruta);
    assert.throws(() => s.procesarNuevos({ mensajes: [m02({ recibidoEn: en(15) })] }), BaseIncompatible);
    assert.equal(volcado(ruta), antes);
    assert.equal(JSON.parse(antes)[0].length, 2);
    assert.equal(s.leerResultado().pedidos.length, 2);
  } finally {
    s.cerrar();
  }
});

test('CA-S7: un idOrigen repetido en la tanda o ya guardado da ya_procesado y no agrega filas', () => {
  const ruta = nueva();
  const s = abrirStore(ruta);
  try {
    const a = m01();
    const r1 = s.procesarNuevos({ mensajes: [a, { ...a }] });
    assert.deepEqual(r1, [
      { clase: 'procesado', idOrigen: a.idOrigen, pedidoId: 'P-0001' },
      { clase: 'ya_procesado', idOrigen: a.idOrigen },
    ]);
    const antes = volcado(ruta);
    const r2 = s.procesarNuevos({ mensajes: [a] });
    assert.deepEqual(r2, [{ clase: 'ya_procesado', idOrigen: a.idOrigen }]);
    assert.equal(volcado(ruta), antes);
  } finally {
    s.cerrar();
  }
});

test('CA-S8: después de reabrir, el próximo pedido es P-0003 y un pedido derivado no se vuelve a derivar', () => {
  const ruta = nueva();
  let s = abrirStore(ruta);
  s.procesarNuevos({ mensajes: [m01(), m02()] });
  s.cerrar();
  s = abrirStore(ruta);
  try {
    const antes = s.leerResultado();
    assert.equal(antes.derivaciones.length, 2);
    const resp = mensaje({ remitente: L, recibidoEn: en(16), hiloOrigen: ['nda-acme@empresa.test'], cuerpo: 'Gracias' });
    const nuevo = mensaje({ remitente: MR, recibidoEn: en(17), cuerpo: 'NDA con Beta Transportes S.A. para evaluar una alianza de transporte' });
    const r = s.procesarNuevos({ mensajes: [resp, nuevo] });
    assert.deepEqual(r.map((x) => x.clase === 'procesado' && x.pedidoId), ['P-0001', 'P-0003']);
    const despues = s.leerResultado();
    assert.equal(despues.derivaciones.filter((d) => d.pedidoId === 'P-0001').length, 1);
    assert.equal(despues.eventos.filter((ev) => ev.pedidoId === 'P-0001' && ev.accion === 'derivado_a_triage').length, 1);
    assert.deepEqual(despues.derivaciones.slice(0, 2), antes.derivaciones);
  } finally {
    s.cerrar();
  }
});

test('CA-S9: hilo, ID en asunto y duplicado se asocian contra pedidos de una tanda anterior', () => {
  const casos: [string, MensajeEntrante, string][] = [
    ['hilo', mensaje({ remitente: L, recibidoEn: en(14), hiloOrigen: ['nda-acme@empresa.test'], cuerpo: 'Gracias' }), 'hilo'],
    ['id_en_asunto', mensaje({ remitente: L, recibidoEn: en(14), asunto: 'Consulta P-0001', cuerpo: 'Una duda' }), 'id_en_asunto'],
    ['duplicado', mensaje({ canal: 'chat', remitente: MR, recibidoEn: en(14), cuerpo: C01 }), 'duplicado'],
  ];
  for (const [nombre, segundo, motivo] of casos) {
    const s = abrirStore(nueva());
    try {
      s.procesarNuevos({ mensajes: [m01()] });
      s.procesarNuevos({ mensajes: [segundo] });
      const r = s.leerResultado();
      assert.equal(r.pedidos.length, 1, nombre);
      assert.equal(r.fusiones.at(-1)?.motivo, motivo, nombre);
      assert.equal(r.fusiones.at(-1)?.pedidoId, 'P-0001', nombre);
    } finally {
      s.cerrar();
    }
  }
});

test('CA-S11: un mensaje con fecha anterior al último procesado se fusiona por duplicado con un pedido guardado y sus eventos llevan su recibidoEn', () => {
  const s = abrirStore(nueva());
  try {
    s.procesarNuevos({ mensajes: [m01()] });
    const chat = mensaje({ canal: 'chat', idOrigen: 'chat:c01', remitente: MR, recibidoEn: en(12, 30), cuerpo: C01 });
    s.procesarNuevos({ mensajes: [chat] });
    const r = s.leerResultado();
    assert.equal(r.pedidos.length, 1);
    assert.equal(r.fusiones.at(-1)?.motivo, 'duplicado');
    assert.equal(r.fusiones.at(-1)?.pedidoId, 'P-0001');
    const acciones = r.eventos.filter((x) => x.en === en(12, 30)).map((x) => x.accion);
    assert.ok(acciones.includes('mensaje_asociado'));
    assert.ok(acciones.includes('solicitante_agregado'));
    assert.deepEqual(r.pedidos[0]?.mensajes, ['nda-acme@empresa.test', 'chat:c01']);
  } finally {
    s.cerrar();
  }
});

test('CA-S11: el original de un hilo que llega después de su respuesta no se asocia hacia atrás', () => {
  const s = abrirStore(nueva());
  try {
    const resp = mensaje({ remitente: L, recibidoEn: en(14), hiloOrigen: ['nda-acme@empresa.test'], cuerpo: 'Plazo: 6 meses' });
    s.procesarNuevos({ mensajes: [resp] });
    s.procesarNuevos({ mensajes: [m01()] });
    const r = s.leerResultado();
    assert.equal(r.pedidos.length, 2);
    assert.equal(r.fusiones.length, 0);
  } finally {
    s.cerrar();
  }
});

test('CA-S12: los errores de lectura se registran una vez, salen como error después de los mensajes y una tanda solo con errores guarda el cursor', () => {
  const s = abrirStore(nueva());
  try {
    const e = { archivo: 'chat/c08.json', motivo: 'autor_desconocido' } as const;
    const a = m01();
    const r1 = s.procesarNuevos({ mensajes: [a], errores: [e] });
    assert.deepEqual(r1, [{ clase: 'procesado', idOrigen: a.idOrigen, pedidoId: 'P-0001' }, { clase: 'error', ...e }]);
    const r2 = s.procesarNuevos({ mensajes: [], errores: [e], cursores: { demo: 'x' } });
    assert.deepEqual(r2, [{ clase: 'error', ...e }]);
    assert.deepEqual(s.leerErroresLectura(), [e]);
    assert.equal(s.leerCursor('demo'), 'x');
    const z = { archivo: 'chat/z.json', motivo: 'autor_desconocido' } as const;
    const b = { archivo: 'chat/a.json', motivo: 'autor_desconocido' } as const;
    s.procesarNuevos({ mensajes: [], errores: [z, b] });
    assert.deepEqual(s.leerErroresLectura(), [e, z, b]);
  } finally {
    s.cerrar();
  }
});

test('CA-S13: leerCursor da null sin valor; los cursores se guardan con la tanda, se sobrescriben, son por fuente y persisten al reabrir', () => {
  const ruta = nueva();
  let s = abrirStore(ruta);
  assert.equal(s.leerCursor('gmail'), null);
  s.procesarNuevos({ mensajes: [m01()], cursores: { gmail: 'a', chat: 'z' } });
  s.procesarNuevos({ mensajes: [], cursores: { gmail: 'b' } });
  assert.equal(s.leerCursor('gmail'), 'b');
  assert.equal(s.leerCursor('chat'), 'z');
  assert.equal(s.leerCursor('otra'), null);
  s.cerrar();
  s = abrirStore(ruta);
  try {
    assert.equal(s.leerCursor('gmail'), 'b');
    assert.equal(s.leerCursor('chat'), 'z');
  } finally {
    s.cerrar();
  }
});

test('CA-S14: una excepción del núcleo deja la base sin cambios, se relanza y el store sigue usable', () => {
  const ruta = nueva();
  const s = abrirStore(ruta);
  try {
    const buenos = [m01(), m02()];
    const malo = mensaje({ remitente: L, recibidoEn: en(20), adjuntos: null as never, cuerpo: 'x' });
    assert.throws(() => s.procesarNuevos({ mensajes: [...buenos, malo], cursores: { demo: 'a' } }));
    const db = new DatabaseSync(ruta);
    assert.equal(db.prepare('SELECT count(*) AS n FROM mensajes').get()?.['n'], 0);
    db.close();
    assert.equal(s.leerCursor('demo'), null);
    const r = s.procesarNuevos({ mensajes: buenos });
    assert.deepEqual(r.map((x) => x.clase), ['procesado', 'procesado']);
  } finally {
    s.cerrar();
  }
});

test('CA-S15: con otro escritor activo procesarNuevos falla sin escribir y después funciona', () => {
  const ruta = nueva();
  const s = abrirStore(ruta);
  try {
    const tanda = { mensajes: [m01()] };
    const otro = new DatabaseSync(ruta);
    otro.exec('BEGIN IMMEDIATE');
    try {
      assert.throws(() => s.procesarNuevos(tanda), { errcode: 5 });
    } finally {
      otro.exec('ROLLBACK');
      otro.close();
    }
    assert.equal(s.leerResultado().pedidos.length, 0);
    assert.deepEqual(s.procesarNuevos(tanda).map((x) => x.clase), ['procesado']);
  } finally {
    s.cerrar();
  }
});

test('entregar: después del COMMIT recibe cada pedido que la tanda creó o cambió, una vez y en su estado final; lo ya procesado no se entrega', () => {
  const store = abrirStore(':memory:');
  const entregados: Pedido[] = [];
  const incompleto = mensaje({ idOrigen: 'o@empresa.test', remitente: L, recibidoEn: en(9), cuerpo: 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Para tener las oficinas limpias' });
  const resp = mensaje({ idOrigen: 'r@empresa.test', remitente: L, recibidoEn: en(10), hiloOrigen: ['o@empresa.test'], cuerpo: 'Plazo: 6 meses' });
  store.procesarNuevos({ mensajes: [incompleto, resp, m01()] }, (p) => { entregados.push(p); });
  assert.deepEqual(entregados.map((p) => [p.id, p.estado]), [['P-0001', 'recibido'], ['P-0002', 'recibido']]);
  assert.deepEqual(entregados[0]?.mensajes, ['o@empresa.test', 'r@empresa.test']);
  entregados.length = 0;
  store.procesarNuevos({ mensajes: [resp] }, (p) => { entregados.push(p); });
  assert.deepEqual(entregados, []);
  assert.doesNotThrow(() => store.procesarNuevos({ mensajes: [m01({ idOrigen: 'x@empresa.test' })] }));   // sin entregar, igual que antes
  store.cerrar();
});
