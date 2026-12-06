import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerBandeja } from '../src/bandeja.ts';
import { procesarBandeja } from '../src/intake.ts';
import { CORTE, recibir } from '../src/recibir.ts';
import type { DependenciasRecibir } from '../src/recibir.ts';
import { crearClienteGmail, ErrorGmail } from '../src/fuentes/gmail-http.ts';
import { FUENTE } from '../src/fuentes/gmail.ts';
import { crearSuscriptor as crearSuscriptorHttp } from '../src/fuentes/pubsub-http.ts';
import { abrirStore } from '../src/store.ts';
import type { Store } from '../src/store.ts';
import { BuzonFalso, correo, demo, fetchDeBuzon } from './buzon-falso.ts';
import { CRED_PRUEBA, fetchDePubSub, relojFalso, SuscriptorFalso, TOPIC_PRUEBA } from './suscriptor-falso.ts';
import type { RelojFalso } from './suscriptor-falso.ts';

const DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url));
const ENV_GMAIL = {
  GMAIL_CLIENT_ID: 'id-cliente-de-prueba', GMAIL_CLIENT_SECRET: 'secreto-de-prueba-no-real', GMAIL_REFRESH_TOKEN: 'refresh-de-prueba-no-real',
};
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const WATCH_VIGENTE = 'watch: vigente hasta 2026-12-13T10:00:00.000Z';

interface Corrida {
  codigo: number; salida: string[]; error: string[];
  clientes: number; suscriptores: number; aperturas: number; cierres: number;
}
interface Extra {
  env?: NodeJS.ProcessEnv;
  crearSuscriptor?: DependenciasRecibir['crearSuscriptor'];
  crearCliente?: DependenciasRecibir['crearCliente'];
  alGuardar?: () => void;   // antes de cada procesarNuevos que trae mensajes
}
interface Prueba {
  tmp: string; base: string; env: NodeJS.ProcessEnv;
  buzon: BuzonFalso; sus: SuscriptorFalso; reloj: RelojFalso; bitacora: string[]; ac: AbortController;
  correr: (argv: string[], extra?: Extra) => Promise<Corrida>;
}

// recibir en proceso: buzón y suscriptor falsos, reloj falso (no duerme) y salidas que juntan líneas.
async function conPrueba(fn: (p: Prueba) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'avisos-'));
  const base = join(tmp, 'b.sqlite');
  const env: NodeJS.ProcessEnv = {
    INTAKE_BASE: base, ...ENV_GMAIL,
    GMAIL_PUBSUB_PROYECTO: 'proyecto-de-prueba', GMAIL_PUBSUB_TOPIC: 'topic-de-prueba',
    GMAIL_PUBSUB_SUSCRIPCION: 'suscripcion-de-prueba',
  };
  const bitacora: string[] = [];
  const buzon = new BuzonFalso();
  const sus = new SuscriptorFalso(bitacora);
  const reloj = relojFalso();
  const ac = new AbortController();
  const correr = async (argv: string[], extra: Extra = {}): Promise<Corrida> => {
    const salida: string[] = [];
    const error: string[] = [];
    let clientes = 0, suscriptores = 0, aperturas = 0, cierres = 0;
    const codigo = await recibir(argv, {
      env: extra.env ?? env,
      salida: (t) => { salida.push(t); },
      error: (t) => { error.push(t); },
      crearCliente: (cred, señal) => { clientes += 1; return extra.crearCliente?.(cred, señal) ?? buzon; },
      crearSuscriptor: (config, cred, señal) => {
        suscriptores += 1;
        return extra.crearSuscriptor?.(config, cred, señal) ?? sus;
      },
      ahora: reloj.ahora,
      esperar: reloj.esperar,
      señal: ac.signal,
      abrirStore: (ruta) => {
        const store = abrirStore(ruta);
        aperturas += 1;
        const cerrar = store.cerrar.bind(store);
        store.cerrar = () => { cierres += 1; cerrar(); };
        const procesar = store.procesarNuevos.bind(store);
        store.procesarNuevos = (tanda) => {
          if (tanda.mensajes.length > 0) {
            bitacora.push('guardar');
            extra.alGuardar?.();
          }
          return procesar(tanda);
        };
        return store;
      },
    });
    return { codigo, salida, error, clientes, suscriptores, aperturas, cierres };
  };
  try {
    await fn({ tmp, base, env, buzon, sus, reloj, bitacora, ac, correr });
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
const resultado = (base: string) => JSON.stringify(leerBase(base, (s) => s.leerResultado()));

test('CA-P1, CA-P4: recibir hace el watch, la sincronización inicial y, ante un aviso, guarda los 12 correos de la demo y recién después confirma', async () => {
  const correos = (await leerBandeja(DEMO)).mensajes.filter((m) => m.canal === 'correo');
  assert.equal(correos.length, 12);
  await conPrueba(async (p) => {
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        for (const c of demo()) p.buzon.agregar(c.id, c.contenido);
        p.sus.publicar({ historyId: '1012' });
      }
      if (n === 2) p.ac.abort();
    };
    const r = await p.correr([]);
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.clientes, 1);
    assert.equal(r.suscriptores, 1);
    assert.deepEqual(p.buzon.watches, ['projects/proyecto-de-prueba/topics/topic-de-prueba']);

    const lineas = [
      WATCH_VIGENTE,
      'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos',
      'avisos: 1 recibidos (historyId máx 1012)',
      'gmail incremental: historyId 1000 -> 1012; 12 leídos (12 procesados, 0 ya procesados, 0 errores), 0 omitidos',
    ];
    const posiciones = lineas.map((l) => r.salida.indexOf(l));
    assert.ok(posiciones.every((i) => i >= 0), `faltan líneas: ${JSON.stringify(r.salida)}`);
    assert.deepEqual(posiciones, [...posiciones].sort((a, b) => a - b));
    assert.equal(r.salida.at(-1), CORTE);

    assert.deepEqual(p.sus.acks, [['ack-de-prueba-1']]);
    assert.deepEqual(p.bitacora, ['pull', 'guardar', 'ack ack-de-prueba-1', 'pull']);
    assert.ok(p.bitacora.indexOf('guardar') < p.bitacora.indexOf('ack ack-de-prueba-1'));
    assert.equal(cursor(p.base), '1012');
    assert.equal(resultado(p.base), JSON.stringify(procesarBandeja(correos)));
  });
});

test('CA-P3: un error no transitorio del watch al arrancar sale con 1 sin sincronizar ni pedir avisos', async () => {
  await conPrueba(async (p) => {
    p.buzon.falloWatch = () => new ErrorGmail('permiso', 403);
    const r = await p.correr([]);
    assert.equal(r.codigo, 1);
    assert.deepEqual(r.error, ['Gmail: permiso (HTTP 403)']);
    assert.deepEqual(r.salida, []);
    assert.deepEqual(p.buzon.llamadas, [], 'no sincronizó');
    assert.deepEqual(p.bitacora, [], 'no pidió avisos');
    assert.equal(p.sus.maximos.length, 0);
    assert.deepEqual([r.aperturas, r.cierres], [1, 1]);
  });
});

test('CA-P5: si guardar la tanda falla sale con 1 sin confirmar y al volver a arrancar el aviso reentregado se guarda', async () => {
  await conPrueba(async (p) => {
    p.sus.antesDePull = (n) => {
      if (n === 1) {
        p.buzon.agregar('a', correo('a'));
        p.sus.publicar({ historyId: '1001' });
      }
      if (n === 3) p.ac.abort();
    };
    let fallos = 1;
    const alGuardar = () => {
      if (fallos > 0) {
        fallos -= 1;
        throw new Error('fallo de prueba');
      }
    };
    const primera = await p.correr([], { alGuardar });
    assert.equal(primera.codigo, 1);
    assert.deepEqual(primera.error, ['Error inesperado: Error']);
    assert.deepEqual(p.sus.acks, []);
    assert.equal(cursor(p.base), '1000');
    assert.deepEqual([primera.aperturas, primera.cierres], [1, 1]);

    p.sus.reentregar();
    const segunda = await p.correr([], { alGuardar });
    assert.equal(segunda.codigo, 0);
    assert.deepEqual(segunda.error, []);
    assert.deepEqual(p.sus.acks, [['ack-de-prueba-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(leerBase(p.base, (s) => s.leerResultado().pedidos.length), 1);
    assert.equal(p.sus.pendientes, 0);
  });
});

test('CA-P5: un fallo transitorio de la sincronización no confirma, se informa y la reentrega guarda y confirma', async () => {
  await conPrueba(async (p) => {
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
    const r = await p.correr([]);
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, ['Gmail: red; se reintenta en 60 s']);
    assert.ok(p.reloj.esperas.includes(10_000));
    assert.deepEqual(p.sus.acks, [['ack-de-prueba-2']]);
    assert.equal(cursor(p.base), '1001');
    assert.equal(leerBase(p.base, (s) => s.leerResultado().pedidos.length), 1);
    assert.equal(r.salida.at(-1), CORTE);
  });
});

test('CA-P6: avisos repetidos, reentregados y con historyId menor no duplican pedidos', async () => {
  await conPrueba(async (p) => {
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
    const r = await p.correr([]);
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.deepEqual(p.sus.acks, [
      ['ack-de-prueba-1', 'ack-de-prueba-2', 'ack-de-prueba-3'],
      ['ack-de-prueba-4'],
    ]);
    assert.ok(antes.length > 2);
    assert.equal(resultado(p.base), antes);
    assert.equal(cursor(p.base), '1003');
    const informes = r.salida.filter((l) => l.startsWith('gmail '));
    assert.deepEqual(informes, [
      'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos',
      'gmail incremental: historyId 1000 -> 1003; 3 leídos (3 procesados, 0 ya procesados, 0 errores), 0 omitidos',
    ]);
  });
});

test('CA-P10: el respaldo corre cada --intervalo (60 por defecto) sin avisos y --intervalo lo cambia', async () => {
  for (const [argv, intervalo, vueltas] of [[[], 60, 130], [['--intervalo', '10'], 10, 35]] as const) {
    await conPrueba(async (p) => {
      const inicio = p.reloj.ahora();
      const respaldos: number[] = [];
      const historial = p.buzon.historial.bind(p.buzon);
      p.buzon.historial = (desde, pagina) => {
        respaldos.push(p.reloj.ahora() - inicio);
        return historial(desde, pagina);
      };
      p.reloj.alEsperar = (n) => { if (n === vueltas) p.ac.abort(); };
      const r = await p.correr([...argv]);
      assert.equal(r.codigo, 0);
      assert.deepEqual(r.error, []);
      assert.ok(p.reloj.esperas.length === vueltas && p.reloj.esperas.every((ms) => ms === 1000), 'solo pausas de pull vacío');
      const esperados = Array.from({ length: Math.floor(vueltas / intervalo) }, (_, i) => (i + 1) * intervalo * 1000);
      assert.deepEqual(respaldos, esperados);
      assert.equal(r.salida.length, 4, 'las sincronizaciones sin novedades no imprimen nada');
      assert.equal(r.salida[0], WATCH_VIGENTE);
      assert.equal(r.salida[1], 'gmail inicial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      assert.match(r.salida[2] ?? '', /^0 mensajes, 0 pedidos/);
      assert.equal(r.salida[3], CORTE);
    });
  }
});

test('CA-P11: un error no transitorio de Pub/Sub sale con 1 con su mensaje cerrado', async () => {
  await conPrueba(async (p) => {
    const r = await p.correr([], {
      crearSuscriptor: (config, cred, señal) => crearSuscriptorHttp(config, cred, {
        fetch: fetchDePubSub(p.sus, { fallas: { pull: [new Response('', { status: 403 })] } }),
        ahora: p.reloj.ahora, señal,
      }),
    });
    assert.equal(r.codigo, 1);
    assert.deepEqual(r.error, ['Pub/Sub: permiso (HTTP 403)']);
    assert.deepEqual(p.sus.acks, []);
    assert.equal(p.sus.maximos.length, 0, 'el pedido falló antes de llegar al suscriptor');
    assert.deepEqual([r.aperturas, r.cierres], [1, 1]);
  });
});

test('CA-P12: una señal en modo continuo cierra la base, imprime CORTE y sale con 0', async () => {
  await conPrueba(async (p) => {
    p.reloj.alEsperar = () => p.ac.abort();
    const r = await p.correr([]);
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.salida.at(-1), CORTE);
    assert.deepEqual([r.aperturas, r.cierres], [1, 1]);
    assert.deepEqual(p.sus.acks, []);
  });
});

test('CA-P13: con variables GMAIL_PUBSUB_* incompletas o inválidas sale con 1 antes de abrir la base; con --una-vez no se leen', async () => {
  await conPrueba(async (p) => {
    const incompleto = await p.correr([], { env: { INTAKE_BASE: p.base, ...ENV_GMAIL, GMAIL_PUBSUB_TOPIC: 'topic-de-prueba' } });
    assert.equal(incompleto.codigo, 1);
    assert.equal(incompleto.error.length, 1);
    for (const v of ['GMAIL_PUBSUB_PROYECTO', 'GMAIL_PUBSUB_SUSCRIPCION']) {
      assert.ok(incompleto.error[0]?.includes(v), v);
    }
    assert.deepEqual([incompleto.aperturas, incompleto.clientes], [0, 0]);
    assert.equal(existsSync(p.base), false);

    const invalido = await p.correr([], { env: { ...p.env, GMAIL_PUBSUB_TOPIC: 'a/b' } });
    assert.equal(invalido.codigo, 1);
    assert.deepEqual(invalido.error, ['La variable GMAIL_PUBSUB_TOPIC no es un nombre válido de Google Cloud.']);
    assert.deepEqual([invalido.aperturas, invalido.clientes], [0, 0]);
    assert.equal(existsSync(p.base), false);

    // Orden: primero las credenciales de Gmail; las GMAIL_PUBSUB_* incompletas ni se mencionan.
    const sinCredenciales = await p.correr([], { env: { INTAKE_BASE: p.base, GMAIL_PUBSUB_TOPIC: 'topic-de-prueba' } });
    assert.equal(sinCredenciales.codigo, 1);
    assert.equal(sinCredenciales.error.length, 1);
    assert.match(sinCredenciales.error[0] ?? '', /^Faltan credenciales de Gmail \(GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN\)/);
    assert.doesNotMatch(sinCredenciales.error[0] ?? '', /GMAIL_PUBSUB/);
    assert.deepEqual([sinCredenciales.aperturas, sinCredenciales.clientes], [0, 0]);
    assert.equal(existsSync(p.base), false);

    const sinBase = await p.correr([], { env: { ...ENV_GMAIL, GMAIL_PUBSUB_TOPIC: 'topic-de-prueba' } });
    assert.equal(sinBase.codigo, 1);
    assert.match(sinBase.error[0] ?? '', /INTAKE_BASE/);
    assert.doesNotMatch(sinBase.error[0] ?? '', /GMAIL_PUBSUB/);

    const unaVez = await p.correr(['--una-vez'], { env: { INTAKE_BASE: p.base, ...ENV_GMAIL, GMAIL_PUBSUB_TOPIC: 'topic-de-prueba' } });
    assert.equal(unaVez.codigo, 0);
    assert.deepEqual(unaVez.error, []);
    assert.deepEqual([unaVez.aperturas, unaVez.clientes, unaVez.suscriptores], [1, 1, 0]);
  });
});

test('CA-P14: sin variables GMAIL_PUBSUB_* o con --una-vez recibir no usa avisos ni watch', async () => {
  await conPrueba(async (p) => {
    p.reloj.alEsperar = (n) => {
      if (n === 1) p.buzon.agregar('a', correo('a'));
      if (n === 3) p.ac.abort();
    };
    const r = await p.correr([], { env: { INTAKE_BASE: p.base, ...ENV_GMAIL } });
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.suscriptores, 0);
    assert.equal(p.buzon.cuentas, 0);
    assert.deepEqual(p.buzon.watches, []);
    assert.deepEqual(p.reloj.esperas, [60_000, 60_000, 60_000]);
    assert.ok(r.salida.some((l) => l.startsWith('gmail incremental: historyId 1000 -> 1001;')));
    assert.ok(!r.salida.some((l) => l.startsWith('watch:') || l.startsWith('avisos:')));
  });

  await conPrueba(async (p) => {
    const r = await p.correr(['--una-vez']);
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.deepEqual([r.clientes, r.suscriptores], [1, 0]);
    assert.equal(p.buzon.cuentas, 0);
    assert.deepEqual(p.buzon.watches, []);
    assert.deepEqual(p.reloj.esperas, []);
    assert.ok(!r.salida.some((l) => l.startsWith('watch:') || l.startsWith('avisos:')));
    assert.equal(cursor(p.base), '1000');
  });
});

test('CA-P15: recibir usa las credenciales de Gmail del archivo también para Pub/Sub, con un token propio y scope acotado', async () => {
  await conPrueba(async (p) => {
    const ruta = join(p.tmp, 'gmail.json');
    writeFileSync(ruta, JSON.stringify(CRED_PRUEBA), { mode: 0o600 });
    const env: NodeJS.ProcessEnv = {
      INTAKE_BASE: p.base, GMAIL_CREDENCIALES: ruta,
      GMAIL_PUBSUB_PROYECTO: 'proyecto-de-prueba', GMAIL_PUBSUB_TOPIC: 'topic-de-prueba', GMAIL_PUBSUB_SUSCRIPCION: 'suscripcion-de-prueba',
    };
    const tokens: { para: string; formulario: URLSearchParams }[] = [];
    const anotar = (para: string, f: typeof fetch): typeof fetch => (async (entrada: string | URL | Request, init?: RequestInit) => {
      if (String(entrada) === URL_TOKEN && init?.method === 'POST') tokens.push({ para, formulario: new URLSearchParams(String(init.body)) });
      return f(entrada, init);
    }) as typeof fetch;
    p.reloj.alEsperar = () => p.ac.abort();
    const r = await p.correr([], {
      env,
      crearCliente: (cred, señal) => crearClienteGmail(cred, {
        fetch: anotar('gmail', fetchDeBuzon(p.buzon)), esperar: async () => {}, señal,
      }),
      crearSuscriptor: (config, cred, señal) => crearSuscriptorHttp(config, cred, {
        fetch: anotar('pubsub', fetchDePubSub(p.sus)), ahora: p.reloj.ahora, señal,
      }),
    });
    assert.equal(r.codigo, 0);
    assert.deepEqual(r.error, []);
    assert.deepEqual(tokens.map((t) => t.para), ['gmail', 'pubsub']);
    const [gmail, pubsub] = tokens.map((t) => t.formulario);
    assert.equal(JSON.stringify(Object.fromEntries(gmail ?? [])), JSON.stringify({
      client_id: CRED_PRUEBA.clientId, client_secret: CRED_PRUEBA.clientSecret, refresh_token: CRED_PRUEBA.refreshToken, grant_type: 'refresh_token',
    }));
    assert.equal(JSON.stringify(Object.fromEntries(pubsub ?? [])), JSON.stringify({
      client_id: CRED_PRUEBA.clientId, client_secret: CRED_PRUEBA.clientSecret, refresh_token: CRED_PRUEBA.refreshToken, grant_type: 'refresh_token',
      scope: 'https://www.googleapis.com/auth/pubsub',
    }));
    assert.deepEqual(p.buzon.watches, [TOPIC_PRUEBA]);
    assert.equal(r.salida.at(-1), CORTE);
  });
});

test('CA-P15: un refresh token sin scope pubsub hace salir a recibir con 1 y la instrucción de reautorizar, después del watch y de la sincronización inicial y sin confirmar', async () => {
  await conPrueba(async (p) => {
    p.sus.publicar({ historyId: '1001' });
    const sensible = 'texto sensible';
    const r = await p.correr([], {
      crearSuscriptor: (config, cred, señal) => crearSuscriptorHttp(config, cred, {
        fetch: fetchDePubSub(p.sus, { fallas: {
          token: [new Response(JSON.stringify({ error: 'invalid_scope', error_description: sensible }), { status: 400 })],
        } }),
        ahora: p.reloj.ahora, señal,
      }),
    });
    assert.equal(r.codigo, 1);
    assert.deepEqual(r.error, ['Pub/Sub: scope_faltante (HTTP 400): volvé a correr npm run autorizar-gmail con --con-avisos']);
    assert.deepEqual(p.buzon.watches, [TOPIC_PRUEBA]);
    assert.ok(p.buzon.llamadas.includes('profile'), 'la sincronización inicial corrió');
    assert.deepEqual(p.sus.acks, []);
    assert.equal(p.sus.maximos.length, 0, 'el pedido falló antes de llegar al suscriptor');
    assert.deepEqual([r.aperturas, r.cierres], [1, 1]);
    assert.ok(![...r.salida, ...r.error].some((l) => l.includes(sensible)));
  });
});
