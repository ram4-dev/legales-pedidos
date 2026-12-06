import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ConfigAvisosInvalida, correrContinuo, decodificarAviso, ErrorPubSub, leerConfigAvisos, PAUSA_FALLA_MS, PAUSA_VACIO_MS, RENOVACION_MS, topeDePull, topicCompleto,
} from '../src/fuentes/gmail-avisos.ts';
import type { Continuo } from '../src/fuentes/gmail-avisos.ts';
import { ErrorGmail } from '../src/fuentes/gmail-http.ts';
import { BuzonFalso } from './buzon-falso.ts';
import { relojFalso, SuscriptorFalso, TOPIC_PRUEBA } from './suscriptor-falso.ts';

const ENV = {
  GMAIL_PUBSUB_PROYECTO: 'proyecto-de-prueba',
  GMAIL_PUBSUB_TOPIC: 'topic-de-prueba',
  GMAIL_PUBSUB_SUSCRIPCION: 'suscripcion-de-prueba',
};

function rechaza(env: NodeJS.ProcessEnv, mensaje: string): string {
  let texto = '';
  assert.throws(() => leerConfigAvisos(env), (err: unknown) => {
    assert.ok(err instanceof ConfigAvisosInvalida);
    texto = err.message;
    assert.equal(texto, mensaje);
    return true;
  });
  return texto;
}

test('CA-P13: leerConfigAvisos devuelve null sin variables, la config con las tres y lanza nombrando las que faltan o las inválidas', () => {
  assert.equal(leerConfigAvisos({}), null);
  assert.equal(leerConfigAvisos({
    GMAIL_PUBSUB_PROYECTO: '', GMAIL_PUBSUB_TOPIC: '', GMAIL_PUBSUB_SUSCRIPCION: '',
  }), null);
  // La cuarta variable de la primera versión ya no existe: sola, no activa los avisos.
  assert.equal(leerConfigAvisos({ GMAIL_PUBSUB_CREDENCIALES: '/x/pubsub.json' }), null);

  const config = leerConfigAvisos(ENV);
  assert.deepEqual(config, {
    proyecto: 'proyecto-de-prueba', topic: 'topic-de-prueba', suscripcion: 'suscripcion-de-prueba'
  });
  assert.equal(topicCompleto(config!), 'projects/proyecto-de-prueba/topics/topic-de-prueba');

  rechaza({ GMAIL_PUBSUB_TOPIC: 'topic-de-prueba' },
    'Faltan variables de los avisos de Gmail (GMAIL_PUBSUB_PROYECTO, GMAIL_PUBSUB_SUSCRIPCION): definí las tres o ninguna.');
  rechaza({ ...ENV, GMAIL_PUBSUB_SUSCRIPCION: '' },
    'Faltan variables de los avisos de Gmail (GMAIL_PUBSUB_SUSCRIPCION): definí las tres o ninguna.');

  const invalida = 'La variable GMAIL_PUBSUB_TOPIC no es un nombre válido de Google Cloud.';
  assert.ok(!rechaza({ ...ENV, GMAIL_PUBSUB_TOPIC: 'a/b' }, invalida).includes('a/b'));
  rechaza({ ...ENV, GMAIL_PUBSUB_TOPIC: 'x'.repeat(256) }, invalida);
  assert.equal(leerConfigAvisos({ ...ENV, GMAIL_PUBSUB_TOPIC: 'x'.repeat(255) })?.topic, 'x'.repeat(255));

  // El proyecto inválido se informa antes que el topic inválido.
  rechaza({ ...ENV, GMAIL_PUBSUB_PROYECTO: 'mal proyecto', GMAIL_PUBSUB_TOPIC: 'a/b' },
    'La variable GMAIL_PUBSUB_PROYECTO no es un nombre válido de Google Cloud.');
  rechaza({ ...ENV, GMAIL_PUBSUB_SUSCRIPCION: 'a?b' },
    'La variable GMAIL_PUBSUB_SUSCRIPCION no es un nombre válido de Google Cloud.');
});

test('CA-P9: decodificarAviso lee base64 estándar y URL, acepta historyId texto o numérico y rechaza lo ilegible', () => {
  const codificar = (o: unknown, formato: 'base64' | 'base64url' = 'base64') => Buffer.from(JSON.stringify(o)).toString(formato);
  const base = { emailAddress: 'legales@empresa.test', historyId: '1013' };
  const esperado = { emailAddress: 'legales@empresa.test', historyId: '1013' };

  assert.deepEqual(decodificarAviso(codificar(base)), esperado);
  assert.deepEqual(decodificarAviso(codificar(base, 'base64url')), esperado);

  // Con relleno que fuerza los caracteres '+' y '/' del alfabeto estándar (y '-' y '_' del de URL).
  const relleno = { ...base, extra: '>>>???~~~' };
  assert.match(codificar(relleno), /[+/]/);
  assert.match(codificar(relleno, 'base64url'), /[-_]/);
  assert.deepEqual(decodificarAviso(codificar(relleno)), esperado);
  assert.deepEqual(decodificarAviso(codificar(relleno, 'base64url')), esperado);

  assert.deepEqual(decodificarAviso(codificar({ ...base, historyId: 1013 })), esperado);
  assert.deepEqual(decodificarAviso(codificar({ ...base, historyId: 0 })), { emailAddress: 'legales@empresa.test', historyId: '0' });

  const ilegibles: [string, string][] = [
    ['vacío', ''],
    ['no es base64 ni JSON', '!!!no-base64!!!'],
    ['arreglo', codificar([])],
    ['objeto vacío', codificar({})],
    ['sin historyId', codificar({ emailAddress: 'legales@empresa.test' })],
    ['sin emailAddress', codificar({ historyId: '1013' })],
    ['historyId no numérico', codificar({ ...base, historyId: 'abc' })],
    ['historyId negativo', codificar({ ...base, historyId: -1 })],
    ['historyId decimal', codificar({ ...base, historyId: 1.5 })],
    ['historyId demasiado largo', codificar({ ...base, historyId: '1'.repeat(21) })],
    ['emailAddress vacío', codificar({ ...base, emailAddress: '' })],
    ['emailAddress no es texto', codificar({ ...base, emailAddress: 7 })],
    ['JSON que no es objeto', codificar('hola')],
    ['null', codificar(null)],
  ];
  for (const [caso, data] of ilegibles) assert.equal(decodificarAviso(data), null, caso);
});

const VENCE = 'watch: vigente hasta 2026-12-13T10:00:00.000Z';
const HORA = 60 * 60 * 1000;

// Un Continuo armado con dobles: el buzón falso hace de ClienteWatch, `sincronizar` es un espía que no usa store y
// todo (suscriptor, watch, salida) escribe en la misma bitácora. Cada test corta el ciclo con `ac.abort()`.
function armar(intervaloMs = 60_000) {
  const bitacora: string[] = [];
  const ac = new AbortController();
  const sus = new SuscriptorFalso(bitacora);
  const reloj = relojFalso();
  const buzon = new BuzonFalso();
  const salida: string[] = [];
  const error: string[] = [];
  const e = { syncs: 0, inicio: reloj.ahora() };
  const c: Continuo = {
    topic: TOPIC_PRUEBA, intervaloMs, suscriptor: sus,
    watch: {
      cuenta: async () => { bitacora.push('cuenta'); return buzon.cuenta(); },
      watch: async (topic) => { bitacora.push('watch'); return buzon.watch(topic); },
    },
    sincronizar: async () => { e.syncs += 1; bitacora.push('sync'); return true; },
    ahora: reloj.ahora, esperar: reloj.esperar,
    salida: (t) => { salida.push(t); bitacora.push(`salida: ${t}`); },
    error: (t) => { error.push(t); },
    señal: ac.signal,
  };
  const sinSalida = () => bitacora.filter((l) => !l.startsWith('salida: '));
  return { c, ac, sus, reloj, buzon, salida, error, bitacora, sinSalida, e, correr: () => correrContinuo(c) };
}

test('CA-P18: ErrorPubSub tiene un mensaje de código cerrado y solo red y cuota_o_servidor son transitorios', () => {
  assert.equal(new ErrorPubSub('red', null).message, 'Pub/Sub: red');
  assert.equal(new ErrorPubSub('permiso', 403).message, 'Pub/Sub: permiso (HTTP 403)');
  for (const codigo of ['red', 'cuota_o_servidor', 'no_autorizado', 'permiso', 'no_existe', 'http'] as const) {
    const e = new ErrorPubSub(codigo, null);
    assert.equal(e.transitorio, codigo === 'red' || codigo === 'cuota_o_servidor', codigo);
    assert.equal(e.codigo, codigo);
    assert.equal(e.name, 'ErrorPubSub');
    assert.ok(e instanceof Error);
    assert.equal(e.cause, undefined);
  }
});

test('CA-P1: al arrancar lee la cuenta, llama a watch con el topic, imprime el vencimiento y sincroniza antes del primer pull', async () => {
  const t = armar();
  t.sus.antesDePull = () => { t.ac.abort(); };
  await t.correr();
  assert.deepEqual(t.bitacora, ['cuenta', 'watch', `salida: ${VENCE}`, 'sync', 'pull']);
  assert.deepEqual(t.buzon.watches, [TOPIC_PRUEBA]);
  assert.equal(new Date(t.buzon.expiracion).toISOString(), '2026-12-13T10:00:00.000Z');
  assert.deepEqual(t.error, []);
});

test('CA-P2: renueva el watch a las 24 h y no antes', async () => {
  const t = armar(60_000);
  t.reloj.alEsperar = (n) => {
    if (n === 1) {
      assert.equal(t.buzon.watches.length, 1);
      t.reloj.avanzar(23 * HORA + 59 * 60_000);
    } else if (n === 2) {
      assert.equal(t.buzon.watches.length, 1);   // 23 h 59 min: todavía no
      t.reloj.avanzar(2 * 60_000);
    }
  };
  t.sus.antesDePull = () => {
    if (t.buzon.watches.length === 2) t.ac.abort();   // la renovación ocurre antes del pedido de avisos
  };
  await t.correr();
  assert.equal(t.buzon.watches.length, 2);
  assert.deepEqual(t.buzon.watches, [TOPIC_PRUEBA, TOPIC_PRUEBA]);
  assert.equal(t.buzon.cuentas, 1);
  assert.deepEqual(t.salida.filter((l) => l.startsWith('watch:')), [VENCE, VENCE]);
  assert.deepEqual(t.error, []);
  assert.equal(RENOVACION_MS, 24 * HORA);
});

test('CA-P3: un error no transitorio al arrancar corta; los transitorios y las renovaciones fallidas se informan y se reintentan en el intervalo', async () => {
  // (a) error de configuración al arrancar: lanza, no sincroniza ni pide avisos.
  const a = armar();
  const permiso = new ErrorGmail('permiso', 403);
  a.buzon.falloWatch = () => permiso;
  await assert.rejects(a.correr(), (e: unknown) => e === permiso);
  assert.equal(a.e.syncs, 0);
  assert.ok(!a.bitacora.includes('pull'));

  // (b) error transitorio al arrancar: se informa, la sincronización inicial corre y el watch se reintenta a los 60 s.
  const b = armar(60_000);
  b.buzon.falloWatch = () => { b.buzon.falloWatch = null; return new ErrorGmail('red', null); };
  b.sus.antesDePull = (n) => {
    if (n === 1) {
      assert.deepEqual(b.error, ['Gmail: red; se reintenta en 60 s']);
      assert.equal(b.e.syncs, 1);
      assert.equal(b.buzon.watches.length, 1);
    }
    if (b.buzon.watches.length === 2) {
      assert.ok(b.reloj.ahora() - b.e.inicio >= 60_000);
      b.ac.abort();
    }
  };
  await b.correr();
  assert.deepEqual(b.error, ['Gmail: red; se reintenta en 60 s']);
  assert.deepEqual(b.salida.filter((l) => l.startsWith('watch:')), [VENCE]);

  // (c) renovación fallida a las 24 h (no transitoria): se informa, no lanza y se reintenta a los 60 s.
  const c = armar(60_000);
  c.reloj.alEsperar = (n) => {
    if (n === 1) {
      c.reloj.avanzar(24 * HORA);
      c.buzon.falloWatch = () => new ErrorGmail('permiso', 403);
    } else if (n === 2) {
      assert.deepEqual(c.error, ['Gmail: permiso (HTTP 403); se reintenta en 60 s']);
      assert.equal(c.buzon.watches.length, 2);
      c.reloj.avanzar(60_000);
      c.buzon.falloWatch = null;
    }
  };
  c.sus.antesDePull = () => {
    if (c.buzon.watches.length === 3) c.ac.abort();
  };
  await c.correr();
  assert.deepEqual(c.error, ['Gmail: permiso (HTTP 403); se reintenta en 60 s']);
  assert.deepEqual(c.salida.filter((l) => l.startsWith('watch:')), [VENCE, VENCE]);
});

test('CA-P4: un aviso propio dispara una sincronización y se confirma después de ella', async () => {
  const t = armar();
  t.sus.antesDePull = (n) => {
    if (n === 1) t.sus.publicar({ historyId: '1013' });
    if (n === 2) t.ac.abort();
  };
  await t.correr();
  assert.deepEqual(t.sinSalida(), ['cuenta', 'watch', 'sync', 'pull', 'sync', 'ack ack-de-prueba-1', 'pull']);
  assert.deepEqual(t.sus.acks, [['ack-de-prueba-1']]);
  assert.ok(t.salida.includes('avisos: 1 recibidos (historyId máx 1013)'));
});

test('CA-P5: si la sincronización devuelve false o lanza no se confirma nada', async () => {
  // (a) false: el aviso queda sin confirmar, se espera 10 s y la reentrega se confirma con su ackId nuevo.
  const a = armar();
  let llamadas = 0;
  a.c.sincronizar = async () => { llamadas += 1; return llamadas !== 2; };
  a.sus.antesDePull = (n) => {
    if (n === 1) a.sus.publicar({ historyId: '1013' });
    if (n === 2) {
      assert.deepEqual(a.sus.acks, []);
      assert.ok(a.reloj.esperas.includes(PAUSA_FALLA_MS));
      assert.equal(a.sus.pendientes, 1);
      a.sus.reentregar();
    }
    if (n === 3) a.ac.abort();
  };
  await a.correr();
  assert.equal(llamadas, 3);
  assert.deepEqual(a.sus.acks, [['ack-de-prueba-2']]);

  // (b) lanza: error fatal, sin confirmar.
  const b = armar();
  let veces = 0;
  const fallo = new Error('fallo de prueba');
  b.c.sincronizar = async () => { veces += 1; if (veces === 2) throw fallo; return true; };
  b.sus.antesDePull = (n) => {
    if (n === 1) b.sus.publicar({ historyId: '1013' });
  };
  await assert.rejects(b.correr(), (e: unknown) => e === fallo);
  assert.deepEqual(b.sus.acks, []);
});

test('CA-P7: una ráfaga de avisos hace una sola sincronización y se confirman todos', async () => {
  const t = armar();
  t.sus.publicar({ historyId: '1005' });
  t.sus.publicar({ historyId: '1009' });
  t.sus.publicar({ historyId: 1007 });
  t.sus.antesDePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.correr();
  assert.equal(t.e.syncs, 2);   // la inicial y una por los tres avisos
  assert.ok(t.salida.includes('avisos: 3 recibidos (historyId máx 1009)'));
  assert.deepEqual(t.sus.acks, [['ack-de-prueba-1', 'ack-de-prueba-2', 'ack-de-prueba-3']]);
  assert.equal(t.sus.maximos[0], 100);

  // Más de 100: el primer pull entrega 100 y el segundo 30, con una sincronización cada uno.
  const g = armar();
  for (let i = 0; i < 130; i++) g.sus.publicar({ historyId: String(2000 + i) });
  g.sus.antesDePull = (n) => { if (n === 3) g.ac.abort(); };
  await g.correr();
  assert.equal(g.e.syncs, 3);
  assert.deepEqual(g.sus.acks.map((x) => x.length), [100, 30]);
  assert.ok(g.salida.includes('avisos: 100 recibidos (historyId máx 2099)'));
  assert.ok(g.salida.includes('avisos: 30 recibidos (historyId máx 2129)'));
});

test('CA-P8: lo que llega durante la sincronización se atiende en una segunda y nunca hay dos a la vez', async () => {
  const t = armar();
  t.sus.publicar({ historyId: '1013' });
  let enCurso = 0, maxEnCurso = 0, llamadas = 0;
  t.c.sincronizar = async () => {
    llamadas += 1;
    enCurso += 1;
    maxEnCurso = Math.max(maxEnCurso, enCurso);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    if (llamadas === 2) {   // la disparada por el primer aviso: durante ella llegan dos más
      t.sus.publicar({ historyId: '1014' });
      t.sus.publicar({ historyId: '1015' });
    }
    for (let i = 0; i < 5; i++) await Promise.resolve();
    enCurso -= 1;
    return true;
  };
  t.sus.antesDePull = (n) => { if (n === 3) t.ac.abort(); };
  await t.correr();
  assert.equal(maxEnCurso, 1);
  assert.equal(llamadas, 3);   // la inicial y dos por avisos
  assert.deepEqual(t.sus.acks, [['ack-de-prueba-1'], ['ack-de-prueba-2', 'ack-de-prueba-3']]);
});

test('CA-P9: los avisos de otra cuenta o ilegibles no sincronizan, se confirman y se informan con cantidad y código', async () => {
  const t = armar();
  t.sus.publicar({ historyId: '1013', emailAddress: 'Legales@Empresa.test' });
  t.sus.publicar({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
  t.sus.publicar({ crudo: '!!!' });
  t.sus.antesDePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.correr();
  assert.equal(t.e.syncs, 2);
  assert.deepEqual(t.sus.acks, [['ack-de-prueba-1', 'ack-de-prueba-2', 'ack-de-prueba-3']]);
  assert.deepEqual(t.salida.filter((l) => l.startsWith('avisos:')), [
    'avisos: 1 recibidos (historyId máx 1013)', 'avisos: 1 ignorados (otra_cuenta)', 'avisos: 1 ignorados (ilegible)',
  ]);

  // Solo ignorables y con el respaldo sin vencer: ninguna sincronización nueva, ack inmediato y sin pausa.
  const s = armar();
  s.sus.antesDePull = (n) => {
    if (n === 1) {
      s.sus.publicar({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
      s.sus.publicar({ crudo: '!!!' });
    }
    if (n === 2) {
      assert.deepEqual(s.reloj.esperas, []);
      s.ac.abort();
    }
  };
  await s.correr();
  assert.equal(s.e.syncs, 1);
  assert.deepEqual(s.sinSalida(), ['cuenta', 'watch', 'sync', 'pull', 'ack ack-de-prueba-1,ack-de-prueba-2', 'pull']);
  assert.deepEqual(s.salida.filter((l) => l.startsWith('avisos:')), ['avisos: 1 ignorados (otra_cuenta)', 'avisos: 1 ignorados (ilegible)']);
});

test('CA-P10: sin avisos sincroniza cada intervalo contado desde el fin de la última sincronización y un pull vacío espera 1 s', async () => {
  const t = armar(60_000);
  const inicios: number[] = [];
  t.c.sincronizar = async () => { inicios.push(t.reloj.ahora()); return true; };
  t.reloj.alEsperar = (n) => { if (n === 130) t.ac.abort(); };
  await t.correr();
  assert.deepEqual(inicios.map((x) => x - t.e.inicio), [0, 60_000, 120_000]);
  assert.ok(t.reloj.esperas.every((ms) => ms === PAUSA_VACIO_MS));
  assert.equal(t.reloj.esperas.length, 130);

  // El plazo se cuenta desde el fin: con una sincronización que tarda 5 s, la siguiente empieza 60 s después de que termine.
  const l = armar(60_000);
  const tramos: { inicio: number; fin: number }[] = [];
  l.c.sincronizar = async () => {
    const inicio = l.reloj.ahora();
    l.reloj.avanzar(5_000);
    tramos.push({ inicio, fin: l.reloj.ahora() });
    return true;
  };
  l.reloj.alEsperar = (n) => { if (n === 140) l.ac.abort(); };
  await l.correr();
  assert.ok(tramos.length >= 2);
  for (let i = 1; i < tramos.length; i++) {
    assert.ok((tramos[i]?.inicio ?? 0) - (tramos[i - 1]?.fin ?? 0) >= 60_000);
  }
});

test('CA-P10: topeDePull acota el pull entre 1 s y 30 s y un pull vencido por tiempo cuenta como vacío', async () => {
  assert.equal(topeDePull(0), 1_000);
  assert.equal(topeDePull(5_000), 5_000);
  assert.equal(topeDePull(60_000), 30_000);
  assert.equal(topeDePull(-5), 1_000);

  const t = armar();
  t.sus.fallas.pull.push(new DOMException('tiempo', 'TimeoutError'));
  t.sus.antesDePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.correr();
  assert.deepEqual(t.error, []);
  assert.deepEqual(t.reloj.esperas, [PAUSA_VACIO_MS]);
  assert.equal(t.e.syncs, 1);
  assert.deepEqual(t.sinSalida().slice(-2), ['pull', 'pull']);
});

test('CA-P10: cada pull recibe una señal propia con tope de tiempo que aborta con TimeoutError sin cortar el ciclo', async () => {
  // AbortSignal.timeout usa un temporizador interno que mock.timers no controla: se reemplaza por un control a mano
  // que registra el tope pedido, para no dormir de verdad.
  const topes: number[] = [];
  const vencimientos: AbortController[] = [];
  mock.method(AbortSignal, 'timeout', (ms: number) => {
    topes.push(ms);
    const control = new AbortController();
    vencimientos.push(control);
    return control.signal;
  });
  try {
    const t = armar(60_000);
    t.sus.antesDePull = (n) => {
      if (n === 1) {
        assert.deepEqual(topes, [30_000]);                  // min(resto del respaldo, 30 s)
      } else {
        const señal = t.sus.señales[0];
        assert.ok(señal !== undefined);
        assert.notEqual(señal, t.c.señal);                  // no es la señal del ciclo
        assert.equal(señal.aborted, false);
        vencimientos[0]?.abort(new DOMException('tiempo', 'TimeoutError'));
        assert.equal(señal.aborted, true);                  // vence el tope: el pull se aborta...
        assert.equal((señal.reason as DOMException).name, 'TimeoutError');
        assert.equal(t.c.señal.aborted, false);             // ...pero el ciclo sigue
        t.ac.abort();
      }
    };
    await t.correr();
    assert.equal(t.sus.señales.length, 2);
  } finally {
    mock.restoreAll();
  }
});

test('CA-P3: si cuenta() falló al arrancar, todo aviso legible cuenta como propio: sincroniza y confirma después', async () => {
  const t = armar();
  t.c.watch.cuenta = async () => { t.bitacora.push('cuenta'); throw new ErrorGmail('red', null); };
  t.sus.antesDePull = (n) => {
    if (n === 1) t.sus.publicar({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
    if (n === 2) t.ac.abort();
  };
  await t.correr();
  assert.deepEqual(t.error, ['Gmail: red; se reintenta en 60 s']);
  assert.equal(t.e.syncs, 2);                                 // la inicial y la del aviso
  assert.deepEqual(t.sinSalida(), ['cuenta', 'sync', 'pull', 'sync', 'ack ack-de-prueba-1', 'pull']);
  assert.deepEqual(t.salida.filter((l) => l.startsWith('avisos:')), ['avisos: 1 recibidos (historyId máx 1013)']);
});

test('CA-P11: un error transitorio de pull o de ack se informa y sigue; uno no transitorio corta', async () => {
  const p = armar();
  p.sus.fallas.pull.push(new ErrorPubSub('red', null));
  p.sus.antesDePull = (n) => { if (n === 2) p.ac.abort(); };
  await p.correr();
  assert.deepEqual(p.error, ['Pub/Sub: red; se reintenta en 10 s']);
  assert.deepEqual(p.reloj.esperas, [10_000]);

  const a = armar();
  a.sus.fallas.ack.push(new ErrorPubSub('cuota_o_servidor', 503));
  a.sus.antesDePull = (n) => {
    if (n === 1) a.sus.publicar({ historyId: '1013' });
    if (n === 2) a.ac.abort();
  };
  await a.correr();
  assert.deepEqual(a.error, ['Pub/Sub: cuota_o_servidor (HTTP 503); los avisos se reentregarán']);
  assert.deepEqual(a.sus.acks, []);
  assert.equal(a.sus.pendientes, 1);

  const fatalPull = armar();
  const permiso = new ErrorPubSub('permiso', 403);
  fatalPull.sus.fallas.pull.push(permiso);
  await assert.rejects(fatalPull.correr(), (e: unknown) => e === permiso);

  const fatalAck = armar();
  const noExiste = new ErrorPubSub('no_existe', 404);
  fatalAck.sus.fallas.ack.push(noExiste);
  fatalAck.sus.publicar({ historyId: '1013' });
  await assert.rejects(fatalAck.correr(), (e: unknown) => e === noExiste);
});

test('CA-P11: con Pub/Sub caído de forma sostenida el respaldo corre en cada intervalo', async () => {
  const p = armar(60_000);
  p.sus.antesDePull = () => { throw new ErrorPubSub('red', null); };
  p.reloj.alEsperar = () => { if (p.reloj.ahora() - p.e.inicio >= 600_000) p.ac.abort(); };
  await p.correr();
  assert.ok(p.e.syncs >= 10 && p.e.syncs <= 11, `syncs: ${p.e.syncs}`);   // la inicial y una por intervalo, no una por falla
  assert.ok(p.error.every((t) => t === 'Pub/Sub: red; se reintenta en 10 s'));
  assert.deepEqual(p.sus.acks, []);

  // Con la señal abortada durante la pausa y el respaldo vencido no se sincroniza.
  const q = armar(60_000);
  q.sus.antesDePull = () => { throw new ErrorPubSub('red', null); };
  q.reloj.alEsperar = () => { q.reloj.avanzar(70_000); q.ac.abort(); };
  await q.correr();
  assert.equal(q.e.syncs, 1);
  assert.deepEqual(q.sus.acks, []);
});

test('CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar', async () => {
  // (1) en el pull: pull lanza el motivo de la señal.
  const a = armar();
  a.sus.antesDePull = () => { a.ac.abort(); };
  await a.correr();
  assert.deepEqual(a.sus.acks, []);
  assert.deepEqual(a.error, []);

  // (2) durante la sincronización con un aviso en la mano: sin ack ni pausa.
  const b = armar();
  b.sus.publicar({ historyId: '1013' });
  let llamadas = 0;
  b.c.sincronizar = async () => {
    llamadas += 1;
    if (llamadas === 2) { b.ac.abort(); return false; }
    return true;
  };
  await b.correr();
  assert.equal(llamadas, 2);
  assert.deepEqual(b.sus.acks, []);
  assert.deepEqual(b.reloj.esperas, []);

  // (3) durante el watch al arrancar: no sincroniza.
  const c = armar();
  c.buzon.falloWatch = () => { c.ac.abort(); return new ErrorGmail('permiso', 403); };
  await c.correr();
  assert.equal(c.e.syncs, 0);
  assert.deepEqual(c.error, []);

  // (4) durante una pausa: esperar lanza el motivo de la señal y no se pide nada más.
  const d = armar();
  d.reloj.alEsperar = () => { d.ac.abort(); };
  await d.correr();
  assert.deepEqual(d.sinSalida().filter((l) => l === 'pull'), ['pull']);
  assert.deepEqual(d.sus.acks, []);
  assert.deepEqual(d.error, []);
});

test('CA-P5 y CA-P12: si la señal se aborta durante la sincronización que devuelve true no se confirma el aviso en la mano', async () => {
  const t = armar();
  t.sus.publicar({ historyId: '1013' });
  let llamadas = 0;
  t.c.sincronizar = async () => {
    llamadas += 1;
    if (llamadas === 2) { t.ac.abort(); return true; }
    return true;
  };
  await t.correr();
  assert.equal(llamadas, 2);
  assert.deepEqual(t.sus.acks, []);
  assert.deepEqual(t.error, []);
  assert.deepEqual(t.reloj.esperas, []);
});

test('CA-P12: si la señal llega durante el ack, que lanza su motivo, el ciclo vuelve sin lanzar ni informar', async () => {
  const t = armar();
  t.sus.publicar({ historyId: '1013' });
  t.sus.ack = async () => {
    t.ac.abort();
    throw t.ac.signal.reason;
  };
  await t.correr();
  assert.deepEqual(t.error, []);
});

test('CA-P3: un error ajeno en una renovación se informa solo con su nombre, sin su mensaje', async () => {
  const t = armar(60_000);
  t.reloj.alEsperar = (n) => {
    if (n === 1) {
      t.reloj.avanzar(24 * HORA);
      t.buzon.falloWatch = () => new Error('sofia.paz@empresa.test');
    } else if (n === 2) {
      t.ac.abort();
    }
  };
  await t.correr();
  assert.deepEqual(t.error, ['Error inesperado: Error; se reintenta en 60 s']);
  assert.ok(!t.error.join('\n').includes('sofia.paz'));
});
