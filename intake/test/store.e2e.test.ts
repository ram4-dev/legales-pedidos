import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { leerBandeja } from '../src/bandeja.ts';
import { procesarBandeja } from '../src/intake.ts';
import { abrirStore } from '../src/store.ts';
import type { Store } from '../src/store.ts';
import type { MensajeEntrante } from '../src/tipos.ts';

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));
const { mensajes, errores } = await leerBandeja(DEMO);
const ordenDemo = (ms: MensajeEntrante[]) => [...ms].sort((a, b) =>
  a.recibidoEn !== b.recibidoEn ? (a.recibidoEn < b.recibidoEn ? -1 : 1) : a.idOrigen < b.idOrigen ? -1 : a.idOrigen > b.idOrigen ? 1 : 0);
const ordenados = ordenDemo(mensajes);
const esperado = JSON.stringify(procesarBandeja(mensajes));

const tmp = mkdtempSync(join(tmpdir(), 'store-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const nueva = () => join(tmp, `demo-${(n += 1)}.sqlite`);

const TABLAS = ['mensajes', 'mensaje_palabras', 'pedidos', 'pedido_adjuntos', 'fusiones', 'posibles_duplicados', 'derivaciones', 'avisos', 'eventos', 'errores_lectura', 'cursores'];
function volcado(ruta: string): string {
  const db = new DatabaseSync(ruta);
  try {
    return JSON.stringify(TABLAS.map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  } finally {
    db.close();
  }
}

function conStore<T>(ruta: string, f: (s: Store) => T): T {
  const s = abrirStore(ruta);
  try {
    return f(s);
  } finally {
    s.cerrar();
  }
}

test('CA-S6: la demo en una tanda da el mismo ResultadoIntake que procesarBandeja, 19 procesados y el error de c08', () => {
  conStore(nueva(), (s) => {
    const r = s.procesarNuevos({ mensajes, errores });
    assert.equal(JSON.stringify(s.leerResultado()), esperado);
    const procesados = r.filter((x) => x.clase === 'procesado');
    assert.equal(procesados.length, 19);
    assert.deepEqual(procesados.map((x) => x.idOrigen), ordenados.map((m) => m.idOrigen));
    const pedidosDe = procesarBandeja(mensajes).pedidos;
    for (const x of procesados) {
      const dueno = pedidosDe.find((p) => p.mensajes.includes(x.idOrigen));
      assert.equal(x.pedidoId, dueno?.id, x.idOrigen);
    }
    assert.deepEqual(s.leerErroresLectura(), [{ archivo: 'chat/c08.json', motivo: 'autor_desconocido' }]);
    assert.equal(r.length, 20);
    assert.deepEqual(r.at(-1), { clase: 'error', archivo: 'chat/c08.json', motivo: 'autor_desconocido' });
  });
});

test('CA-S7: reprocesar la demo da 19 ya_procesado, el mismo resultado y una sola fila de error; [...demo, ...demo] da 19 procesados', () => {
  conStore(nueva(), (s) => {
    s.procesarNuevos({ mensajes, errores });
    const r = s.procesarNuevos({ mensajes, errores });
    assert.equal(r.filter((x) => x.clase === 'ya_procesado').length, 19);
    assert.equal(r.filter((x) => x.clase === 'procesado').length, 0);
    assert.equal(JSON.stringify(s.leerResultado()), esperado);
    assert.equal(s.leerErroresLectura().length, 1);
  });
  conStore(nueva(), (s) => {
    const r = s.procesarNuevos({ mensajes: [...mensajes, ...mensajes], errores });
    assert.equal(r.filter((x) => x.clase === 'procesado').length, 19);
    assert.equal(r.filter((x) => x.clase === 'ya_procesado').length, 19);
    assert.equal(JSON.stringify(s.leerResultado()), esperado);
  });
});

test('CA-S10: la demo ordenada partida en k = 0…19, y en tres tandas con reapertura, da el mismo resultado', () => {
  for (let k = 0; k <= 19; k++) {
    conStore(nueva(), (s) => {
      s.procesarNuevos({ mensajes: ordenados.slice(0, k), errores });
      s.procesarNuevos({ mensajes: ordenados.slice(k), errores });
      assert.equal(JSON.stringify(s.leerResultado()), esperado, `k = ${k}`);
    });
  }
  const ruta = nueva();
  for (const [de, hasta] of [[0, 6], [6, 13], [13, 19]] as const) {
    conStore(ruta, (s) => { s.procesarNuevos({ mensajes: ordenados.slice(de, hasta), errores }); });
  }
  conStore(ruta, (s) => {
    assert.equal(JSON.stringify(s.leerResultado()), esperado);
    assert.equal(s.leerErroresLectura().length, 1);
  });
});

test('CA-S11: la demo en el orden de leerBandeja cortada en k = 12 da 12 pedidos (m06 llega antes que chat:c04)', () => {
  const primera = conStore(nueva(), (s) => {
    s.procesarNuevos({ mensajes: mensajes.slice(0, 12) });
    return s.leerResultado().pedidos.map((p) => [p.id, p.mensajes[0]]);
  });
  assert.ok(primera.length > 0);
  conStore(nueva(), (s) => {
    s.procesarNuevos({ mensajes: mensajes.slice(0, 12) });
    s.procesarNuevos({ mensajes: mensajes.slice(12) });
    const pedidos = s.leerResultado().pedidos;
    assert.equal(pedidos.length, 12);
    assert.deepEqual(pedidos.slice(0, primera.length).map((p) => [p.id, p.mensajes[0]]), primera);
  });
});

test('CA-S14: un fallo a mitad de la escritura deja las 11 tablas idénticas, el cursor anterior y el store usable', () => {
  const ruta = nueva();
  conStore(ruta, (s) => {
    s.procesarNuevos({ mensajes: ordenados.slice(0, 5), cursores: { demo: 'a' } });
    const otra = new DatabaseSync(ruta);
    otra.exec(`CREATE TRIGGER falla BEFORE INSERT ON eventos WHEN (SELECT count(*) FROM eventos) >= 10 BEGIN SELECT RAISE(ABORT, 'falla'); END;`);
    otra.close();
    const antes = volcado(ruta);
    const resto = { mensajes: ordenados.slice(5), errores, cursores: { demo: 'b' } };
    assert.throws(() => s.procesarNuevos(resto));
    assert.equal(volcado(ruta), antes);
    assert.equal(s.leerCursor('demo'), 'a');
    const drop = new DatabaseSync(ruta);
    drop.exec('DROP TRIGGER falla');
    drop.close();
    s.procesarNuevos(resto);
    assert.equal(JSON.stringify(s.leerResultado()), esperado);
    assert.equal(s.leerCursor('demo'), 'b');
  });
});
