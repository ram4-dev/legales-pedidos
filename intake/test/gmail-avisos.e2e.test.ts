import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerBandeja } from '../src/bandeja.ts';
import { procesarBandeja } from '../src/intake.ts';
import { correrContinuo } from '../src/fuentes/gmail-avisos.ts';
import { ErrorGmail } from '../src/fuentes/gmail-http.ts';
import { FUENTE } from '../src/fuentes/gmail.ts';
import { abrirStore } from '../src/store.ts';
import type { Store } from '../src/store.ts';
import { BuzonFalso, correo, demo } from './buzon-falso.ts';
import { relojFalso, SuscriptorFalso, TOPIC_PRUEBA } from './suscriptor-falso.ts';
import type { RelojFalso } from './suscriptor-falso.ts';
import { crearVuelta } from './vuelta-de-prueba.ts';

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));
const WATCH_VIGENTE = 'watch: vigente hasta 2026-12-13T10:00:00.000Z';

interface Corrida { salida: string[]; error: string[]; rechazo: unknown }   // rechazo: lo que lanzó correrContinuo (undefined si volvió)
interface Ciclo {
  base: string; buzon: BuzonFalso; sus: SuscriptorFalso; reloj: RelojFalso; bitacora: string[];
  ac: AbortController;   // reasignable entre corridas
  correr(o?: { alGuardar?: () => void }): Promise<Corrida>;
}

// correrContinuo directo contra una base real: buzón y suscriptor falsos, reloj falso (no duerme).
async function conCiclo(fn: (p: Ciclo) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'avisos-'));
  const bitacora: string[] = [];
  const p: Ciclo = {
    base: join(tmp, 'b.sqlite'), buzon: new BuzonFalso(), sus: new SuscriptorFalso(bitacora), reloj: relojFalso(),
    bitacora, ac: new AbortController(),
    correr: async (o = {}) => {
      const salida: string[] = [];
      const error: string[] = [];
      let rechazo: unknown;
      const store = abrirStore(p.base);
      try {
        const procesar = store.procesarNuevos.bind(store);
        store.procesarNuevos = (tanda) => {
          if (tanda.mensajes.length > 0) {
            bitacora.push('guardar');
            o.alGuardar?.();
          }
          return procesar(tanda);
        };
        const señal = p.ac.signal;
        const salidaFn = (t: string) => { salida.push(t); };
        const errorFn = (t: string) => { error.push(t); };
        try {
          await correrContinuo({
            topic: TOPIC_PRUEBA, intervaloMs: 60_000, suscriptor: p.sus, watch: p.buzon,
            sincronizar: crearVuelta({ cliente: p.buzon, destino: store, salida: salidaFn, error: errorFn, señal, segundos: 60 }),
            ahora: p.reloj.ahora, esperar: p.reloj.esperar, salida: salidaFn, error: errorFn, señal,
          });
        } catch (e) {
          rechazo = e;
        }
      } finally {
        store.cerrar();
      }
      return { salida, error, rechazo };
    },
  };
  try {
    await fn(p);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function leerBase<T>(base: string, fn: (store: Store) => T): T {
  const store = abrirStore(base);
  try {
    return fn(store);
  } finally {
    store.cerrar();
  }
}

const cursor = (base: string) => leerBase(base, (s) => s.leerCursor(FUENTE));
const pedidos = (base: string) => leerBase(base, (s) => s.leerResultado().pedidos.length);
const resultado = (base: string) => JSON.stringify(leerBase(base, (s) => s.leerResultado()));

test('CA-P1, CA-P4: el ciclo hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma', async () => {
  const correos = (await leerBandeja(DEMO)).mensajes.filter((m) => m.canal === 'correo');
  assert.equal(correos.length, 12);
  await conCiclo(async (p) => {
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        for (const c of demo()) p.buzon.agregar(c.id, c.contenido);
        p.sus.publicar({ historyId: '1012' });
      }
      if (n === 2) p.ac.abort();
    };
    const r = await p.correr();
    assert.equal(r.rechazo, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(p.buzon.watches, [TOPIC_PRUEBA]);

    const lineas = [
      WATCH_VIGENTE,
      'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos',
      'avisos: 1 recibidos (historyId máx 1012)',
      'gmail incremental: historyId 1000 -> 1012; 12 leídos (12 procesados, 0 ya procesados, 0 errores), 0 omitidos',
    ];
    const posiciones = lineas.map((l) => r.salida.indexOf(l));
    assert.ok(posiciones.every((i) => i >= 0), `faltan líneas: ${JSON.stringify(r.salida)}`);
    assert.deepEqual(posiciones, [...posiciones].sort((a, b) => a - b));

    assert.deepEqual(p.sus.acks, [['ack-de-prueba-1']]);
    assert.deepEqual(p.bitacora, ['pull', 'guardar', 'ack ack-de-prueba-1', 'pull']);
    assert.equal(cursor(p.base), '1012');
    assert.equal(resultado(p.base), JSON.stringify(procesarBandeja(correos)));
  });
});

test('CA-P5: si guardar la tanda falla el ciclo rechaza sin confirmar y al volver a correrlo el aviso reentregado se guarda', async () => {
  await conCiclo(async (p) => {
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        p.buzon.agregar('a', correo('a'));
        p.sus.publicar({ historyId: '1001' });
      }
      if (n === 3) p.ac.abort();
    };
    let fallos = 1;
    const falla = new Error('fallo de prueba');
    const alGuardar = () => {
      if (fallos > 0) {
        fallos -= 1;
        throw falla;
      }
    };
    const primera = await p.correr({ alGuardar });
    assert.equal(primera.rechazo, falla);
    assert.deepEqual(p.sus.acks, []);
    assert.equal(cursor(p.base), '1000');

    p.sus.reentregar();
    p.ac = new AbortController();
    const segunda = await p.correr({ alGuardar });
    assert.equal(segunda.rechazo, undefined);
    assert.deepEqual(segunda.error, []);
    assert.deepEqual(p.sus.acks, [['ack-de-prueba-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(pedidos(p.base), 1);
    assert.equal(p.sus.pendientes, 0);
  });
});

test('CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma', async () => {
  await conCiclo(async (p) => {
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        p.buzon.agregar('a', correo('a'));
        p.buzon.fallarEn = 'a';
        p.buzon.error = () => new ErrorGmail('red', null);
        p.sus.publicar({ historyId: '1001' });
      }
      if (n === 3) p.ac.abort();
    };
    p.reloj.alEsperar = (n) => {
      if (n === 1) {
        assert.deepEqual(p.sus.acks, [], 'nada confirmado tras el fallo');
        p.buzon.fallarEn = null;
        p.sus.reentregar();
      }
    };
    const r = await p.correr();
    assert.equal(r.rechazo, undefined);
    assert.deepEqual(r.error, ['Gmail: red; se reintenta en 60 s']);
    assert.ok(p.reloj.esperas.includes(10_000));
    assert.deepEqual(p.sus.acks, [['ack-de-prueba-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(pedidos(p.base), 1);
  });
});

test('CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos', async () => {
  await conCiclo(async (p) => {
    let antes = '';
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        p.buzon.agregar('a', correo('a'));
        p.buzon.agregar('b', correo('b', '10:05'));
        p.buzon.agregar('c', correo('c', '10:10'));
        p.sus.publicar({ historyId: '1013' });
        p.sus.publicar({ historyId: '1013' });
        p.sus.publicar({ historyId: '1010' });
      }
      if (n === 4) p.ac.abort();
    };
    p.reloj.alEsperar = (n) => {
      if (n === 1) {
        antes = resultado(p.base);
        p.sus.publicar({ historyId: '1013' });   // el mismo aviso llega de nuevo después de confirmado
      }
    };
    const r = await p.correr();
    assert.equal(r.rechazo, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(p.sus.acks, [
      ['ack-de-prueba-1', 'ack-de-prueba-2', 'ack-de-prueba-3'],
      ['ack-de-prueba-4'],
    ]);
    assert.ok(antes.length > 2);
    assert.equal(resultado(p.base), antes);
    assert.equal(cursor(p.base), '1003');
    assert.deepEqual(r.salida.filter((l) => l.startsWith('gmail ')), [
      'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos',
      'gmail incremental: historyId 1000 -> 1003; 3 leídos (3 procesados, 0 ya procesados, 0 errores), 0 omitidos',
    ]);
  });
});

test('CA-P10: sin avisos, el respaldo guarda un mail del que nunca hubo aviso y no confirma nada', async () => {
  await conCiclo(async (p) => {
    const inicio = p.reloj.ahora();
    const respaldos: number[] = [];
    const historial = p.buzon.historial.bind(p.buzon);
    p.buzon.historial = (desde, pagina) => {
      respaldos.push(p.reloj.ahora() - inicio);
      return historial(desde, pagina);
    };
    p.reloj.alEsperar = (n) => {
      if (n === 10) p.buzon.agregar('a', correo('a'));   // sin publicar ningún aviso
      if (n === 70) p.ac.abort();
    };
    const r = await p.correr();
    assert.equal(r.rechazo, undefined);
    assert.deepEqual(r.error, []);
    assert.deepEqual(respaldos, [60_000], 'solo el respaldo sincroniza');
    assert.deepEqual(p.sus.acks, []);
    assert.equal(cursor(p.base), '1001');
    assert.equal(pedidos(p.base), 1);
    assert.ok(p.reloj.esperas.every((ms) => ms === 1000), 'solo pausas de pull vacío');
    assert.ok(r.salida.includes('gmail incremental: historyId 1000 -> 1001; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos'));
    assert.ok(!r.salida.some((l) => l.startsWith('avisos:')));
  });
});

test('CA-P5, CA-P12: si la señal llega durante la sincronización que guarda, no se confirma y la reentrega no duplica', async () => {
  await conCiclo(async (p) => {
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        p.buzon.agregar('a', correo('a'));
        p.sus.publicar({ historyId: '1001' });
      }
    };
    const primera = await p.correr({ alGuardar: () => p.ac.abort() });
    assert.equal(primera.rechazo, undefined);
    assert.deepEqual(p.sus.acks, []);
    assert.equal(cursor(p.base), '1001', 'la tanda sí se guardó');
    assert.equal(pedidos(p.base), 1);
    assert.equal(p.sus.pendientes, 1);

    p.ac = new AbortController();
    p.sus.reentregar();
    p.sus.antesDePull = (n) => { if (n === 3) p.ac.abort(); };
    const segunda = await p.correr();
    assert.equal(segunda.rechazo, undefined);
    assert.deepEqual(p.sus.acks, [['ack-de-prueba-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(pedidos(p.base), 1);
    assert.equal(p.sus.pendientes, 0);
    assert.ok(!segunda.salida.some((l) => l.startsWith('gmail ')), 'no hay nada que informar');
  });
});
