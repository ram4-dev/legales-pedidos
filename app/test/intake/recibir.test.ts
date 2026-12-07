import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BuzonFalso, correo, demo, envSinGmail, roto } from './buzon-falso.ts';
import { CORTE, lineaInforme, recibir, USO } from '../../src/intake/recibir.ts';
import { ErrorGmail } from '../../src/intake/fuentes/gmail-http.ts';
import { FUENTE, ImportacionConCursor } from '../../src/intake/fuentes/gmail.ts';
import type { InformeTanda } from '../../src/intake/fuentes/gmail.ts';
import { abrirStore } from '../../src/intake/store.ts';
import type { ResultadoEntrada, Store } from '../../src/intake/store.ts';
import { armarReporte } from '../../src/intake/reporte.ts';
import { resumen } from '../../src/intake/resumen.ts';
import { APP } from './rutas-de-prueba.ts';

const ENV_GMAIL = {
  GMAIL_CLIENT_ID: 'id-cliente-de-prueba', GMAIL_CLIENT_SECRET: 'secreto-de-prueba-no-real', GMAIL_REFRESH_TOKEN: 'refresh-de-prueba-no-real',
};

interface Corrida { codigo: number; salida: string[]; error: string[]; esperas: number[]; clientes: number; aperturas: number; cierres: number }
interface Extra { env?: NodeJS.ProcessEnv; alEsperar?: (n: number) => void }
interface Prueba {
  tmp: string; base: string; buzon: BuzonFalso; ac: AbortController;
  correr: (argv: string[], extra?: Extra) => Promise<Corrida>;
}

// recibir en proceso: buzón falso como cliente, esperar espía (no duerme) y salidas que juntan líneas.
async function conPrueba(fn: (p: Prueba) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  const base = join(tmp, 'b.sqlite');
  const buzon = new BuzonFalso();
  const ac = new AbortController();
  const correr = async (argv: string[], extra: Extra = {}): Promise<Corrida> => {
    const salida: string[] = [];
    const error: string[] = [];
    const esperas: number[] = [];
    let clientes = 0, aperturas = 0, cierres = 0;
    const codigo = await recibir(argv, {
      env: extra.env ?? { INTAKE_BASE: base, ...ENV_GMAIL },
      salida: (t) => { salida.push(t); },
      error: (t) => { error.push(t); },
      crearCliente: () => { clientes += 1; return buzon; },
      esperar: async (ms) => { esperas.push(ms); extra.alEsperar?.(esperas.length); },
      señal: ac.signal,
      abrirStore: (ruta) => {
        const store = abrirStore(ruta);
        aperturas += 1;
        const cerrar = store.cerrar.bind(store);
        store.cerrar = () => { cierres += 1; cerrar(); };
        return store;
      },
    });
    return { codigo, salida, error, esperas, clientes, aperturas, cierres };
  };
  try {
    await fn({ tmp, base, buzon, ac, correr });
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

const lanzar = (args: string[], env: NodeJS.ProcessEnv) =>
  spawnSync(process.execPath, ['src/intake/recibir.ts', ...args], { cwd: APP, encoding: 'utf8', env });

const esResumen = (l: string | undefined) => /^\d+ mensajes, \d+ pedidos/.test(l ?? '');

test('CA-G21: argumentos inválidos imprimen el uso y salen con 1 sin crear la base', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  try {
    const base = join(tmp, 'b.sqlite');
    const casos = [
      ['--x'], ['pos'],
      ['--intervalo', '5'], ['--intervalo', '3601'], ['--intervalo', '1.5'],
      ['--una-vez', '--intervalo', '60'],
      ['--importar', '0'], ['--importar', '501'], ['--importar', '1.5'], ['--importar', 'abc'],
      ['--base', ''], ['--intervalo', ''], ['--credenciales', ''], ['--importar', ''],
    ];
    for (const a of casos) {
      const r = lanzar(a, envSinGmail({ INTAKE_BASE: base }));
      assert.equal(r.status, 1, a.join(' '));
      assert.ok(r.stderr.includes(USO), a.join(' '));
      assert.equal(r.stdout, '', a.join(' '));
      assert.equal(existsSync(base), false, a.join(' '));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('CA-G22: sin base o sin credenciales sale con 1, nombra las variables y no crea la base', async () => {
  await conPrueba(async (p) => {
    const sinBase = lanzar(['--una-vez'], envSinGmail());
    assert.equal(sinBase.status, 1);
    assert.match(sinBase.stderr, /INTAKE_BASE/);
    assert.equal(sinBase.stdout, '');

    const sinCred = lanzar(['--una-vez'], envSinGmail({ INTAKE_BASE: p.base }));
    assert.equal(sinCred.status, 1);
    for (const v of ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN']) assert.ok(sinCred.stderr.includes(v), v);
    assert.equal(existsSync(p.base), false);

    const ruta = join(p.tmp, 'gmail.json');
    writeFileSync(ruta, JSON.stringify({
      clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', refreshToken: 'refresh-de-prueba-no-real',
    }), { mode: 0o600 });
    chmodSync(ruta, 0o644);
    const r = await p.correr(['--una-vez', '--credenciales', ruta], { env: { INTAKE_BASE: p.base } });
    assert.equal(r.codigo, 1);
    assert.equal(r.error.length, 1);
    assert.match(r.error[0] ?? '', /chmod 600/);
    assert.doesNotMatch(r.error[0] ?? '', /secreto-de-prueba-no-real/);
    assert.equal(r.clientes, 0);
    assert.deepEqual(r.salida, []);
    assert.equal(existsSync(p.base), false);
  });
});

test('CA-G23: --una-vez imprime la línea de informe y el resumen del estado acumulado', async () => {
  await conPrueba(async (p) => {
    const r1 = await p.correr(['--una-vez']);
    assert.equal(r1.codigo, 0);
    assert.deepEqual(r1.error, []);
    assert.deepEqual(r1.esperas, []);
    assert.equal(r1.salida.length, 2);
    assert.equal(r1.salida[0], 'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos');
    assert.ok(r1.salida[1]?.startsWith('0 mensajes, 0 pedidos'));

    for (const c of demo()) p.buzon.agregar(c.id, c.contenido);
    p.buzon.agregar('roto', roto);
    const r2 = await p.correr(['--una-vez']);
    assert.equal(r2.codigo, 0);
    assert.deepEqual(r2.error, []);
    const esperado = leerBase(p.base, (store) => {
      const resultado = store.leerResultado();
      return resumen(armarReporte({
        mensajesLeidos: resultado.pedidos.reduce((n, x) => n + x.mensajes.length, 0),
        erroresLectura: store.leerErroresLectura(),
        resultado,
        esperado: null,
      }));
    });
    assert.deepEqual(r2.salida, [
      'gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos',
      esperado,
    ]);
    assert.ok(esperado.startsWith('12 mensajes, '));
    assert.ok(esperado.includes('gmail:roto: sin_remitente'));
  });
});

test('CA-G23: lineaInforme da el formato exacto para los cuatro modos y el tope', () => {
  const entradas = (procesados: number, ya: number, errores: number): ResultadoEntrada[] => [
    ...Array.from({ length: procesados }, (_, i): ResultadoEntrada => ({ clase: 'procesado', idOrigen: `p${i}@empresa.test`, pedidoId: 'PED-0001' })),
    ...Array.from({ length: ya }, (_, i): ResultadoEntrada => ({ clase: 'ya_procesado', idOrigen: `y${i}@empresa.test` })),
    ...Array.from({ length: errores }, (_, i): ResultadoEntrada => ({ clase: 'error', archivo: `gmail:e${i}`, motivo: 'sin_remitente' })),
  ];
  const casos: [InformeTanda, string][] = [
    [{ modo: 'inicial', desde: null, hasta: '1000', omitidos: 0, hayMas: false, entradas: [] },
      'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos'],
    [{ modo: 'incremental', desde: '1000', hasta: '1013', omitidos: 0, hayMas: false, entradas: entradas(12, 0, 1) },
      'gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos'],
    [{ modo: 'resincronizacion', desde: '1013', hasta: '1020', omitidos: 1, hayMas: false, entradas: entradas(1, 12, 1) },
      'gmail resincronizacion: historyId 1013 -> 1020; 14 leídos (1 procesados, 12 ya procesados, 1 errores), 1 omitidos'],
    [{ modo: 'importacion', desde: null, hasta: '1003', omitidos: 0, hayMas: true, entradas: entradas(2, 0, 0) },
      'gmail importacion: historyId - -> 1003; 2 leídos (2 procesados, 0 ya procesados, 0 errores), 0 omitidos; tope alcanzado: puede haber más mensajes sin leer'],
  ];
  for (const [inf, linea] of casos) assert.equal(lineaInforme(inf), linea);
});

test('CA-G24: en bucle espera el intervalo, calla las vueltas sin novedades, reintenta errores transitorios y corta con los demás', async () => {
  for (const [extra, intervalo] of [[[], 60], [['--intervalo', '10'], 10]] as const) {
    await conPrueba(async (p) => {
      const r = await p.correr([...extra], {
        alEsperar: (n) => {
          if (n === 1) p.buzon.agregar('A', correo('A'));
          if (n === 2) {
            p.buzon.agregar('B', correo('B', '10:05', 'sofia.paz@empresa.test'));
            p.buzon.fallarEn = 'B';
            p.buzon.error = () => new ErrorGmail('red', null);
          }
          if (n === 3) p.buzon.fallarEn = null;
          if (n === 5) p.ac.abort();
        },
      });
      assert.equal(r.codigo, 0);
      assert.deepEqual(r.error, [`Gmail: red; se reintenta en ${intervalo} s`]);
      assert.deepEqual(r.esperas, Array(5).fill(intervalo * 1000));
      assert.equal(r.clientes, 1);
      assert.equal(r.salida.length, 7);
      assert.equal(r.salida[0], 'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      assert.equal(r.salida[2], 'gmail incremental: historyId 1000 -> 1001; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      assert.equal(r.salida[4], 'gmail incremental: historyId 1001 -> 1002; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      for (const i of [1, 3, 5]) assert.ok(esResumen(r.salida[i]), `línea ${i}`);
      assert.equal(r.salida[6], CORTE);
      assert.equal(leerBase(p.base, (s) => s.leerCursor(FUENTE)), '1002');
    });
  }

  await conPrueba(async (p) => {
    const r = await p.correr([], {
      alEsperar: (n) => {
        if (n === 1) {
          p.buzon.agregar('A', correo('A'));
          p.buzon.fallarEn = 'A';
          p.buzon.error = () => new ErrorGmail('permiso', 403);
        }
        if (n > 1) p.ac.abort();   // red de seguridad: no debería llegar
      },
    });
    assert.equal(r.codigo, 1);
    assert.deepEqual(r.error, ['Gmail: permiso (HTTP 403)']);
    assert.equal(r.esperas.length, 1);
    assert.equal(r.salida.length, 2);
    assert.equal(leerBase(p.base, (s) => s.leerCursor(FUENTE)), '1000');
  });
});

test('CA-G25: una señal durante la tanda o la espera corta con 0 sin guardar la tanda a medias', async () => {
  await conPrueba(async (p) => {
    const r = await p.correr([], {
      alEsperar: (n) => {
        if (n === 1) p.buzon.agregar('a', correo('a'));
        if (n === 2) {
          for (const c of demo()) p.buzon.agregar(c.id, c.contenido);
          p.buzon.fallarEn = 'm07';
          p.buzon.error = () => { p.ac.abort(); return new DOMException('corte', 'AbortError'); };
        }
        if (n > 2) throw new Error('no debería volver a esperar');
      },
    });
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.salida.length, 5);
    assert.equal(r.salida.at(-1), CORTE);
    leerBase(p.base, (s) => {
      assert.equal(s.leerCursor(FUENTE), '1001');
      assert.equal(s.leerResultado().pedidos.length, 1);
      assert.deepEqual(s.leerErroresLectura(), []);
    });
  });

  await conPrueba(async (p) => {
    const r = await p.correr([], {
      alEsperar: () => { p.ac.abort(); throw p.ac.signal.reason; },
    });
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.salida.length, 3);
    assert.equal(r.salida.at(-1), CORTE);
    assert.equal(leerBase(p.base, (s) => s.leerCursor(FUENTE)), '1000');
  });
});

test('CA-G24, CA-G25: la base se abre una sola vez por proceso y se cierra al terminar, al cortar o ante un error', async () => {
  await conPrueba(async (p) => {
    const bucle = await p.correr([], {
      alEsperar: (n) => {
        if (n === 1) p.buzon.agregar('a', correo('a'));
        if (n === 3) p.ac.abort();
      },
    });
    assert.equal(bucle.codigo, 0);
    assert.equal(bucle.esperas.length, 3);
    assert.deepEqual([bucle.aperturas, bucle.cierres], [1, 1], 'bucle de varias vueltas cortado por señal');
  });

  await conPrueba(async (p) => {
    const unaVez = await p.correr(['--una-vez']);
    assert.equal(unaVez.codigo, 0);
    assert.deepEqual([unaVez.aperturas, unaVez.cierres], [1, 1], '--una-vez');
  });

  await conPrueba(async (p) => {
    const enEspera = await p.correr([], { alEsperar: () => { p.ac.abort(); throw p.ac.signal.reason; } });
    assert.equal(enEspera.salida.at(-1), CORTE);
    assert.deepEqual([enEspera.aperturas, enEspera.cierres], [1, 1], 'corte durante la espera');
  });

  await conPrueba(async (p) => {
    assert.equal((await p.correr(['--una-vez'])).codigo, 0);
    p.buzon.agregar('a', correo('a'));
    p.buzon.fallarEn = 'a';
    p.buzon.error = () => { p.ac.abort(); return new DOMException('corte', 'AbortError'); };
    const enTanda = await p.correr([]);
    assert.equal(enTanda.salida.at(-1), CORTE);
    assert.deepEqual([enTanda.aperturas, enTanda.cierres], [1, 1], 'corte durante la tanda');
  });

  await conPrueba(async (p) => {
    assert.equal((await p.correr(['--una-vez'])).codigo, 0);
    p.buzon.agregar('a', correo('a'));
    p.buzon.fallarEn = 'a';
    p.buzon.error = () => new ErrorGmail('permiso', 403);
    const error = await p.correr([], { alEsperar: () => p.ac.abort() });
    assert.equal(error.codigo, 1);
    assert.deepEqual([error.aperturas, error.cierres], [1, 1], 'error que corta');

    const sinCred = await p.correr(['--una-vez'], { env: { INTAKE_BASE: p.base } });
    assert.equal(sinCred.codigo, 1);
    assert.deepEqual([sinCred.aperturas, sinCred.cierres], [0, 0], 'sin credenciales no se abre la base');
  });
});

test('CA-G26: con --una-vez un error sale con 1 y solo muestra códigos; --importar con cursor es error de uso', async () => {
  await conPrueba(async (p) => {
    assert.equal((await p.correr(['--una-vez'])).codigo, 0);

    p.buzon.agregar('x', correo('x'));
    p.buzon.fallarEn = 'x';
    p.buzon.error = () => new ErrorGmail('red', null);
    const red = await p.correr(['--una-vez']);
    assert.equal(red.codigo, 1);
    assert.deepEqual(red.error, ['Gmail: red']);
    assert.deepEqual(red.salida, []);
    assert.equal(leerBase(p.base, (s) => s.leerCursor(FUENTE)), '1000');

    p.buzon.error = () => new TypeError('Asunto: NDA con Acme Logística S.A.');
    const raro = await p.correr(['--una-vez']);
    assert.equal(raro.codigo, 1);
    assert.deepEqual(raro.error, ['Error inesperado: TypeError']);
    assert.deepEqual(raro.salida, []);

    p.buzon.llamadas = [];
    const importar = await p.correr(['--importar', '5'], { alEsperar: () => p.ac.abort() });
    assert.equal(importar.codigo, 1);
    assert.deepEqual(importar.error, [new ImportacionConCursor().message]);
    assert.deepEqual(importar.salida, []);
    assert.deepEqual(importar.esperas, []);
    assert.deepEqual(p.buzon.llamadas, []);
  });

  await conPrueba(async (p) => {
    writeFileSync(p.base, 'texto plano de prueba, no es una base\n');
    const r = await p.correr(['--una-vez']);
    assert.equal(r.codigo, 1);
    assert.deepEqual(r.error, [`La base ${p.base} no es un archivo SQLite.`]);
    assert.equal(r.clientes, 0);
  });
});

test('CA-G13: --importar vale solo en la primera vuelta del bucle', async () => {
  await conPrueba(async (p) => {
    p.buzon.agregar('a', correo('a'));
    p.buzon.agregar('b', correo('b', '10:05'));
    p.buzon.agregar('c', correo('c', '10:10'));
    const r = await p.correr(['--importar', '2'], {
      alEsperar: (n) => {
        if (n === 1) p.buzon.agregar('d', correo('d', '10:15'));
        if (n === 2) p.ac.abort();
      },
    });
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.salida[0], 'gmail importacion: historyId - -> 1003; 2 leídos (2 procesados, 0 ya procesados, 0 errores), 0 omitidos; tope alcanzado: puede haber más mensajes sin leer');
    assert.equal(r.salida[2], 'gmail incremental: historyId 1003 -> 1004; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos');
    assert.equal(r.salida.at(-1), CORTE);
    assert.equal(r.salida.length, 5);
  });
});
