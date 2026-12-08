import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runContinuous, decodeNotice, PubSubError, FAILURE_PAUSE_MS, EMPTY_PAUSE_MS, RENEWAL_MS, pullCap,
} from '../../src/intake/sources/gmail-notices.ts';
import type { Continuous } from '../../src/intake/sources/gmail-notices.ts';
import { GmailError } from '../../src/intake/sources/gmail-http.ts';
import { FakeMailbox } from './fake-mailbox.ts';
import { fakeClock, FakeSubscriber, TEST_TOPIC } from './fake-subscriber.ts';

test('CA-P9: decodificarAviso lee base64 estándar y URL, acepta historyId texto o numérico y rechaza lo ilegible', () => {
  const encode = (o: unknown, format: 'base64' | 'base64url' = 'base64') => Buffer.from(JSON.stringify(o)).toString(format);
  const base = { emailAddress: 'legales@empresa.test', historyId: '1013' };
  const expected = { emailAddress: 'legales@empresa.test', historyId: '1013' };

  assert.deepEqual(decodeNotice(encode(base)), expected);
  assert.deepEqual(decodeNotice(encode(base, 'base64url')), expected);

  // Con relleno que fuerza los caracteres '+' y '/' del alfabeto estándar (y '-' y '_' del de URL).
  const padding = { ...base, extra: '>>>???~~~' };
  assert.match(encode(padding), /[+/]/);
  assert.match(encode(padding, 'base64url'), /[-_]/);
  assert.deepEqual(decodeNotice(encode(padding)), expected);
  assert.deepEqual(decodeNotice(encode(padding, 'base64url')), expected);

  assert.deepEqual(decodeNotice(encode({ ...base, historyId: 1013 })), expected);
  assert.deepEqual(decodeNotice(encode({ ...base, historyId: 0 })), { emailAddress: 'legales@empresa.test', historyId: '0' });

  const unreadable: [string, string][] = [
    ['empty', ''],
    ['no es base64 ni JSON', '!!!no-base64!!!'],
    ['array', encode([])],
    ['objeto vacío', encode({})],
    ['sin historyId', encode({ emailAddress: 'legales@empresa.test' })],
    ['sin emailAddress', encode({ historyId: '1013' })],
    ['historyId no numérico', encode({ ...base, historyId: 'abc' })],
    ['historyId negativo', encode({ ...base, historyId: -1 })],
    ['historyId decimal', encode({ ...base, historyId: 1.5 })],
    ['historyId demasiado largo', encode({ ...base, historyId: '1'.repeat(21) })],
    ['emailAddress vacío', encode({ ...base, emailAddress: '' })],
    ['emailAddress no es texto', encode({ ...base, emailAddress: 7 })],
    ['JSON que no es objeto', encode('hola')],
    ['null', encode(null)],
  ];
  for (const [testCase, data] of unreadable) assert.equal(decodeNotice(data), null, testCase);
});

const EXPIRES = 'watch: vigente hasta 2026-12-13T10:00:00.000Z';
const HOUR = 60 * 60 * 1000;

// Un Continuo armado con dobles: el buzón falso hace de ClienteWatch, `sincronizar` es un espía que no usa store y
// todo (suscriptor, watch, salida) escribe en la misma bitácora. Cada test corta el ciclo con `ac.abort()`.
function build(intervalMs = 60_000) {
  const log: string[] = [];
  const ac = new AbortController();
  const their = new FakeSubscriber(log);
  const clock = fakeClock();
  const mailbox = new FakeMailbox();
  const output: string[] = [];
  const error: string[] = [];
  const e = { syncs: 0, start: clock.now() };
  const c: Continuous = {
    topic: TEST_TOPIC, intervalMs, subscriber: their,
    watch: {
      account: async () => { log.push('account'); return mailbox.account(); },
      watch: async (topic) => { log.push('watch'); return mailbox.watch(topic); },
    },
    sync: async () => { e.syncs += 1; log.push('sync'); return true; },
    now: clock.now, wait: clock.wait,
    output: (t) => { output.push(t); log.push(`salida: ${t}`); },
    error: (t) => { error.push(t); },
    signal: ac.signal,
  };
  const noOutput = () => log.filter((l) => !l.startsWith('salida: '));
  return { c, ac, their, clock, mailbox, output, error, log, noOutput, e, run: () => runContinuous(c) };
}

test('CA-P18: PubSubError tiene un mensaje de código cerrado y solo red y cuota_o_servidor son transitorios', () => {
  assert.equal(new PubSubError('network', null).message, 'Pub/Sub: network');
  assert.equal(new PubSubError('permission', 403).message, 'Pub/Sub: permission (HTTP 403)');
  for (const code of ['network', 'quota_or_server', 'not_authorized', 'permission', 'not_exists', 'http'] as const) {
    const e = new PubSubError(code, null);
    assert.equal(e.transient, code === 'network' || code === 'quota_or_server', code);
    assert.equal(e.code, code);
    assert.equal(e.name, 'PubSubError');
    assert.ok(e instanceof Error);
    assert.equal(e.cause, undefined);
  }
});

test('CA-P1: al arrancar lee la cuenta, llama a watch con el topic, imprime el vencimiento y sincroniza antes del primer pull', async () => {
  const t = build();
  t.their.beforePull = () => { t.ac.abort(); };
  await t.run();
  assert.deepEqual(t.log, ['account', 'watch', `salida: ${EXPIRES}`, 'sync', 'pull']);
  assert.deepEqual(t.mailbox.watches, [TEST_TOPIC]);
  assert.equal(new Date(t.mailbox.expiration).toISOString(), '2026-12-13T10:00:00.000Z');
  assert.deepEqual(t.error, []);
});

test('CA-P2: renueva el watch a las 24 h y no antes', async () => {
  const t = build(60_000);
  t.clock.onWait = (n) => {
    if (n === 1) {
      assert.equal(t.mailbox.watches.length, 1);
      t.clock.advance(23 * HOUR + 59 * 60_000);
    } else if (n === 2) {
      assert.equal(t.mailbox.watches.length, 1);   // 23 h 59 min: todavía no
      t.clock.advance(2 * 60_000);
    }
  };
  t.their.beforePull = () => {
    if (t.mailbox.watches.length === 2) t.ac.abort();   // la renovación ocurre antes del pedido de avisos
  };
  await t.run();
  assert.equal(t.mailbox.watches.length, 2);
  assert.deepEqual(t.mailbox.watches, [TEST_TOPIC, TEST_TOPIC]);
  assert.equal(t.mailbox.accounts, 1);
  assert.deepEqual(t.output.filter((l) => l.startsWith('watch:')), [EXPIRES, EXPIRES]);
  assert.deepEqual(t.error, []);
  assert.equal(RENEWAL_MS, 24 * HOUR);
});

test('CA-P3: un error no transitorio al arrancar corta; los transitorios y las renovaciones fallidas se informan y se reintentan en el intervalo', async () => {
  // (a) error de configuración al arrancar: lanza, no sincroniza ni pide avisos.
  const a = build();
  const permission = new GmailError('permission', 403);
  a.mailbox.watchFailure = () => permission;
  await assert.rejects(a.run(), (e: unknown) => e === permission);
  assert.equal(a.e.syncs, 0);
  assert.ok(!a.log.includes('pull'));

  // (b) error transitorio al arrancar: se informa, la sincronización inicial corre y el watch se reintenta a los 60 s.
  const b = build(60_000);
  b.mailbox.watchFailure = () => { b.mailbox.watchFailure = null; return new GmailError('network', null); };
  b.their.beforePull = (n) => {
    if (n === 1) {
      assert.deepEqual(b.error, ['Gmail: network; se reintenta en 60 s']);
      assert.equal(b.e.syncs, 1);
      assert.equal(b.mailbox.watches.length, 1);
    }
    if (b.mailbox.watches.length === 2) {
      assert.ok(b.clock.now() - b.e.start >= 60_000);
      b.ac.abort();
    }
  };
  await b.run();
  assert.deepEqual(b.error, ['Gmail: network; se reintenta en 60 s']);
  assert.deepEqual(b.output.filter((l) => l.startsWith('watch:')), [EXPIRES]);

  // (c) renovación fallida a las 24 h (no transitoria): se informa, no lanza y se reintenta a los 60 s.
  const c = build(60_000);
  c.clock.onWait = (n) => {
    if (n === 1) {
      c.clock.advance(24 * HOUR);
      c.mailbox.watchFailure = () => new GmailError('permission', 403);
    } else if (n === 2) {
      assert.deepEqual(c.error, ['Gmail: permission (HTTP 403); se reintenta en 60 s']);
      assert.equal(c.mailbox.watches.length, 2);
      c.clock.advance(60_000);
      c.mailbox.watchFailure = null;
    }
  };
  c.their.beforePull = () => {
    if (c.mailbox.watches.length === 3) c.ac.abort();
  };
  await c.run();
  assert.deepEqual(c.error, ['Gmail: permission (HTTP 403); se reintenta en 60 s']);
  assert.deepEqual(c.output.filter((l) => l.startsWith('watch:')), [EXPIRES, EXPIRES]);
});

test('CA-P4: un aviso propio dispara una sincronización y se confirma después de ella', async () => {
  const t = build();
  t.their.beforePull = (n) => {
    if (n === 1) t.their.publish({ historyId: '1013' });
    if (n === 2) t.ac.abort();
  };
  await t.run();
  assert.deepEqual(t.noOutput(), ['account', 'watch', 'sync', 'pull', 'sync', 'ack test-ack-1', 'pull']);
  assert.deepEqual(t.their.acks, [['test-ack-1']]);
  assert.ok(t.output.includes('avisos: 1 recibidos (historyId máx 1013)'));
});

test('CA-P5: si la sincronización devuelve false o lanza no se confirma nada', async () => {
  // (a) false: el aviso queda sin confirmar, se espera 10 s y la reentrega se confirma con su ackId nuevo.
  const a = build();
  let calls = 0;
  a.c.sync = async () => { calls += 1; return calls !== 2; };
  a.their.beforePull = (n) => {
    if (n === 1) a.their.publish({ historyId: '1013' });
    if (n === 2) {
      assert.deepEqual(a.their.acks, []);
      assert.ok(a.clock.waits.includes(FAILURE_PAUSE_MS));
      assert.equal(a.their.pending, 1);
      a.their.redeliver();
    }
    if (n === 3) a.ac.abort();
  };
  await a.run();
  assert.equal(calls, 3);
  assert.deepEqual(a.their.acks, [['test-ack-2']]);

  // (b) lanza: error fatal, sin confirmar.
  const b = build();
  let times = 0;
  const failure = new Error('fallo de prueba');
  b.c.sync = async () => { times += 1; if (times === 2) throw failure; return true; };
  b.their.beforePull = (n) => {
    if (n === 1) b.their.publish({ historyId: '1013' });
  };
  await assert.rejects(b.run(), (e: unknown) => e === failure);
  assert.deepEqual(b.their.acks, []);
});

test('CA-P7: una ráfaga de avisos hace una sola sincronización y se confirman todos', async () => {
  const t = build();
  t.their.publish({ historyId: '1005' });
  t.their.publish({ historyId: '1009' });
  t.their.publish({ historyId: 1007 });
  t.their.beforePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.run();
  assert.equal(t.e.syncs, 2);   // la inicial y una por los tres avisos
  assert.ok(t.output.includes('avisos: 3 recibidos (historyId máx 1009)'));
  assert.deepEqual(t.their.acks, [['test-ack-1', 'test-ack-2', 'test-ack-3']]);
  assert.equal(t.their.max[0], 100);

  // Más de 100: el primer pull entrega 100 y el segundo 30, con una sincronización cada uno.
  const g = build();
  for (let i = 0; i < 130; i++) g.their.publish({ historyId: String(2000 + i) });
  g.their.beforePull = (n) => { if (n === 3) g.ac.abort(); };
  await g.run();
  assert.equal(g.e.syncs, 3);
  assert.deepEqual(g.their.acks.map((x) => x.length), [100, 30]);
  assert.ok(g.output.includes('avisos: 100 recibidos (historyId máx 2099)'));
  assert.ok(g.output.includes('avisos: 30 recibidos (historyId máx 2129)'));
});

test('CA-P8: lo que llega durante la sincronización se atiende en una segunda y nunca hay dos a la vez', async () => {
  const t = build();
  t.their.publish({ historyId: '1013' });
  let inProgress = 0, maxInProgress = 0, calls = 0;
  t.c.sync = async () => {
    calls += 1;
    inProgress += 1;
    maxInProgress = Math.max(maxInProgress, inProgress);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    if (calls === 2) {   // la disparada por el primer aviso: durante ella llegan dos más
      t.their.publish({ historyId: '1014' });
      t.their.publish({ historyId: '1015' });
    }
    for (let i = 0; i < 5; i++) await Promise.resolve();
    inProgress -= 1;
    return true;
  };
  t.their.beforePull = (n) => { if (n === 3) t.ac.abort(); };
  await t.run();
  assert.equal(maxInProgress, 1);
  assert.equal(calls, 3);   // la inicial y dos por avisos
  assert.deepEqual(t.their.acks, [['test-ack-1'], ['test-ack-2', 'test-ack-3']]);
});

test('CA-P9: los avisos de otra cuenta o ilegibles no sincronizan, se confirman y se informan con cantidad y código', async () => {
  const t = build();
  t.their.publish({ historyId: '1013', emailAddress: 'Legales@Empresa.test' });
  t.their.publish({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
  t.their.publish({ raw: '!!!' });
  t.their.beforePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.run();
  assert.equal(t.e.syncs, 2);
  assert.deepEqual(t.their.acks, [['test-ack-1', 'test-ack-2', 'test-ack-3']]);
  assert.deepEqual(t.output.filter((l) => l.startsWith('avisos:')), [
    'avisos: 1 recibidos (historyId máx 1013)', 'avisos: 1 ignorados (other_account)', 'avisos: 1 ignorados (unreadable)',
  ]);

  // Solo ignorables y con el respaldo sin vencer: ninguna sincronización nueva, ack inmediato y sin pausa.
  const s = build();
  s.their.beforePull = (n) => {
    if (n === 1) {
      s.their.publish({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
      s.their.publish({ raw: '!!!' });
    }
    if (n === 2) {
      assert.deepEqual(s.clock.waits, []);
      s.ac.abort();
    }
  };
  await s.run();
  assert.equal(s.e.syncs, 1);
  assert.deepEqual(s.noOutput(), ['account', 'watch', 'sync', 'pull', 'ack test-ack-1,test-ack-2', 'pull']);
  assert.deepEqual(s.output.filter((l) => l.startsWith('avisos:')), ['avisos: 1 ignorados (other_account)', 'avisos: 1 ignorados (unreadable)']);
});

test('CA-P10: sin avisos sincroniza cada intervalo contado desde el fin de la última sincronización y un pull vacío espera 1 s', async () => {
  const t = build(60_000);
  const starts: number[] = [];
  t.c.sync = async () => { starts.push(t.clock.now()); return true; };
  t.clock.onWait = (n) => { if (n === 130) t.ac.abort(); };
  await t.run();
  assert.deepEqual(starts.map((x) => x - t.e.start), [0, 60_000, 120_000]);
  assert.ok(t.clock.waits.every((ms) => ms === EMPTY_PAUSE_MS));
  assert.equal(t.clock.waits.length, 130);

  // El plazo se cuenta desde el fin: con una sincronización que tarda 5 s, la siguiente empieza 60 s después de que termine.
  const l = build(60_000);
  const segments: { start: number; end: number }[] = [];
  l.c.sync = async () => {
    const start = l.clock.now();
    l.clock.advance(5_000);
    segments.push({ start, end: l.clock.now() });
    return true;
  };
  l.clock.onWait = (n) => { if (n === 140) l.ac.abort(); };
  await l.run();
  assert.ok(segments.length >= 2);
  for (let i = 1; i < segments.length; i++) {
    assert.ok((segments[i]?.start ?? 0) - (segments[i - 1]?.end ?? 0) >= 60_000);
  }
});

test('CA-P10: topeDePull acota el pull entre 1 s y 30 s y un pull vencido por tiempo cuenta como vacío', async () => {
  assert.equal(pullCap(0), 1_000);
  assert.equal(pullCap(5_000), 5_000);
  assert.equal(pullCap(60_000), 30_000);
  assert.equal(pullCap(-5), 1_000);

  const t = build();
  t.their.failures.pull.push(new DOMException('time', 'TimeoutError'));
  t.their.beforePull = (n) => { if (n === 2) t.ac.abort(); };
  await t.run();
  assert.deepEqual(t.error, []);
  assert.deepEqual(t.clock.waits, [EMPTY_PAUSE_MS]);
  assert.equal(t.e.syncs, 1);
  assert.deepEqual(t.noOutput().slice(-2), ['pull', 'pull']);
});

test('CA-P10: cada pull recibe una señal propia con tope de tiempo que aborta con TimeoutError sin cortar el ciclo', async () => {
  // AbortSignal.timeout usa un temporizador interno que mock.timers no controla: se reemplaza por un control a mano
  // que registra el tope pedido, para no dormir de verdad.
  const caps: number[] = [];
  const expirations: AbortController[] = [];
  mock.method(AbortSignal, 'timeout', (ms: number) => {
    caps.push(ms);
    const control = new AbortController();
    expirations.push(control);
    return control.signal;
  });
  try {
    const t = build(60_000);
    t.their.beforePull = (n) => {
      if (n === 1) {
        assert.deepEqual(caps, [30_000]);                  // min(resto del respaldo, 30 s)
      } else {
        const signal = t.their.signals[0];
        assert.ok(signal !== undefined);
        assert.notEqual(signal, t.c.signal);                  // no es la señal del ciclo
        assert.equal(signal.aborted, false);
        expirations[0]?.abort(new DOMException('time', 'TimeoutError'));
        assert.equal(signal.aborted, true);                  // vence el tope: el pull se aborta...
        assert.equal((signal.reason as DOMException).name, 'TimeoutError');
        assert.equal(t.c.signal.aborted, false);             // ...pero el ciclo sigue
        t.ac.abort();
      }
    };
    await t.run();
    assert.equal(t.their.signals.length, 2);
  } finally {
    mock.restoreAll();
  }
});

test('CA-P3: si cuenta() falló al arrancar, todo aviso legible cuenta como propio: sincroniza y confirma después', async () => {
  const t = build();
  t.c.watch.account = async () => { t.log.push('account'); throw new GmailError('network', null); };
  t.their.beforePull = (n) => {
    if (n === 1) t.their.publish({ historyId: '1013', emailAddress: 'sofia.paz@empresa.test' });
    if (n === 2) t.ac.abort();
  };
  await t.run();
  assert.deepEqual(t.error, ['Gmail: network; se reintenta en 60 s']);
  assert.equal(t.e.syncs, 2);                                 // la inicial y la del aviso
  assert.deepEqual(t.noOutput(), ['account', 'sync', 'pull', 'sync', 'ack test-ack-1', 'pull']);
  assert.deepEqual(t.output.filter((l) => l.startsWith('avisos:')), ['avisos: 1 recibidos (historyId máx 1013)']);
});

test('CA-P11: un error transitorio de pull o de ack se informa y sigue; uno no transitorio corta', async () => {
  const p = build();
  p.their.failures.pull.push(new PubSubError('network', null));
  p.their.beforePull = (n) => { if (n === 2) p.ac.abort(); };
  await p.run();
  assert.deepEqual(p.error, ['Pub/Sub: network; se reintenta en 10 s']);
  assert.deepEqual(p.clock.waits, [10_000]);

  const a = build();
  a.their.failures.ack.push(new PubSubError('quota_or_server', 503));
  a.their.beforePull = (n) => {
    if (n === 1) a.their.publish({ historyId: '1013' });
    if (n === 2) a.ac.abort();
  };
  await a.run();
  assert.deepEqual(a.error, ['Pub/Sub: quota_or_server (HTTP 503); los avisos se reentregarán']);
  assert.deepEqual(a.their.acks, []);
  assert.equal(a.their.pending, 1);

  const fatalPull = build();
  const permission = new PubSubError('permission', 403);
  fatalPull.their.failures.pull.push(permission);
  fatalPull.their.beforePull = (n) => { if (n === 2) fatalPull.ac.abort(); };   // corte que el ciclo no puede tragarse: si no corta en el 1.º pull, termina sin error
  await assert.rejects(fatalPull.run(), (e: unknown) => e === permission);

  const fatalAck = build();
  const notExists = new PubSubError('not_exists', 404);
  fatalAck.their.failures.ack.push(notExists);
  fatalAck.their.publish({ historyId: '1013' });
  fatalAck.their.beforePull = (n) => { if (n === 2) fatalAck.ac.abort(); };
  await assert.rejects(fatalAck.run(), (e: unknown) => e === notExists);
});

test('CA-P11: con Pub/Sub caído de forma sostenida el respaldo corre en cada intervalo', async () => {
  const p = build(60_000);
  p.their.beforePull = () => { throw new PubSubError('network', null); };
  p.clock.onWait = () => { if (p.clock.now() - p.e.start >= 600_000) p.ac.abort(); };
  await p.run();
  assert.ok(p.e.syncs >= 10 && p.e.syncs <= 11, `syncs: ${p.e.syncs}`);   // la inicial y una por intervalo, no una por falla
  assert.ok(p.error.every((t) => t === 'Pub/Sub: network; se reintenta en 10 s'));
  assert.deepEqual(p.their.acks, []);

  // Con la señal abortada durante la pausa y el respaldo vencido no se sincroniza.
  const q = build(60_000);
  q.their.beforePull = () => { throw new PubSubError('network', null); };
  q.clock.onWait = () => { q.clock.advance(70_000); q.ac.abort(); };
  await q.run();
  assert.equal(q.e.syncs, 1);
  assert.deepEqual(q.their.acks, []);
});

test('CA-P12: la señal corta el ciclo en el pull, durante la sincronización, en el watch y en las pausas sin confirmar', async () => {
  // (1) en el pull: pull lanza el motivo de la señal.
  const a = build();
  a.their.beforePull = () => { a.ac.abort(); };
  await a.run();
  assert.deepEqual(a.their.acks, []);
  assert.deepEqual(a.error, []);

  // (2) durante la sincronización con un aviso en la mano: sin ack ni pausa.
  const b = build();
  b.their.publish({ historyId: '1013' });
  let calls = 0;
  b.c.sync = async () => {
    calls += 1;
    if (calls === 2) { b.ac.abort(); return false; }
    return true;
  };
  await b.run();
  assert.equal(calls, 2);
  assert.deepEqual(b.their.acks, []);
  assert.deepEqual(b.clock.waits, []);

  // (3) durante el watch al arrancar: no sincroniza.
  const c = build();
  c.mailbox.watchFailure = () => { c.ac.abort(); return new GmailError('permission', 403); };
  await c.run();
  assert.equal(c.e.syncs, 0);
  assert.deepEqual(c.error, []);

  // (4) durante una pausa: esperar lanza el motivo de la señal y no se pide nada más.
  const d = build();
  d.clock.onWait = () => { d.ac.abort(); };
  await d.run();
  assert.deepEqual(d.noOutput().filter((l) => l === 'pull'), ['pull']);
  assert.deepEqual(d.their.acks, []);
  assert.deepEqual(d.error, []);
});

test('CA-P5 y CA-P12: si la señal se aborta durante la sincronización que devuelve true no se confirma el aviso en la mano', async () => {
  const t = build();
  t.their.publish({ historyId: '1013' });
  let calls = 0;
  t.c.sync = async () => {
    calls += 1;
    if (calls === 2) { t.ac.abort(); return true; }
    return true;
  };
  await t.run();
  assert.equal(calls, 2);
  assert.deepEqual(t.their.acks, []);
  assert.deepEqual(t.error, []);
  assert.deepEqual(t.clock.waits, []);
});

test('CA-P12: si la señal llega durante el ack, que lanza su motivo, el ciclo vuelve sin lanzar ni informar', async () => {
  const t = build();
  t.their.publish({ historyId: '1013' });
  t.their.ack = async () => {
    t.ac.abort();
    throw t.ac.signal.reason;
  };
  await t.run();
  assert.deepEqual(t.error, []);
});

test('CA-P3: un error ajeno en una renovación se informa solo con su nombre, sin su mensaje', async () => {
  const t = build(60_000);
  t.clock.onWait = (n) => {
    if (n === 1) {
      t.clock.advance(24 * HOUR);
      t.mailbox.watchFailure = () => new Error('sofia.paz@empresa.test');
    } else if (n === 2) {
      t.ac.abort();
    }
  };
  await t.run();
  assert.deepEqual(t.error, ['Error inesperado: Error; se reintenta en 60 s']);
  assert.ok(!t.error.join('\n').includes('sofia.paz'));
});
