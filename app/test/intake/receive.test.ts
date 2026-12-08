import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeMailbox, email, demo, envWithoutGmail, broken } from './fake-mailbox.ts';
import { CUT, reportLine, receive, USAGE } from '../../src/intake/receive.ts';
import { GmailError } from '../../src/intake/sources/gmail-http.ts';
import { SOURCE, ImportWithCursor } from '../../src/intake/sources/gmail.ts';
import type { BatchReport } from '../../src/intake/sources/gmail.ts';
import { openStore } from '../../src/intake/store.ts';
import type { EntryResult, Store } from '../../src/intake/store.ts';
import { buildReport } from '../../src/intake/report.ts';
import { overview } from '../../src/intake/overview.ts';
import { APP } from './test-paths.ts';

const ENV_GMAIL = {
  GMAIL_CLIENT_ID: 'test-client-id', GMAIL_CLIENT_SECRET: 'not-real-test-secret', GMAIL_REFRESH_TOKEN: 'not-real-test-refresh',
};

interface Run { code: number; output: string[]; error: string[]; waits: number[]; clients: number; openings: number; closures: number }
interface Extra { env?: NodeJS.ProcessEnv; onWait?: (n: number) => void }
interface Test {
  tmp: string; base: string; mailbox: FakeMailbox; ac: AbortController;
  run: (argv: string[], extra?: Extra) => Promise<Run>;
}

// recibir en proceso: buzón falso como cliente, esperar espía (no duerme) y salidas que juntan líneas.
async function withTest(fn: (p: Test) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  const base = join(tmp, 'b.sqlite');
  const mailbox = new FakeMailbox();
  const ac = new AbortController();
  const run = async (argv: string[], extra: Extra = {}): Promise<Run> => {
    const output: string[] = [];
    const error: string[] = [];
    const waits: number[] = [];
    let clients = 0, openings = 0, closures = 0;
    const code = await receive(argv, {
      env: extra.env ?? { INTAKE_BASE: base, ...ENV_GMAIL },
      output: (t) => { output.push(t); },
      error: (t) => { error.push(t); },
      createClient: () => { clients += 1; return mailbox; },
      wait: async (ms) => { waits.push(ms); extra.onWait?.(waits.length); },
      signal: ac.signal,
      openStore: (path) => {
        const store = openStore(path);
        openings += 1;
        const close = store.close.bind(store);
        store.close = () => { closures += 1; close(); };
        return store;
      },
    });
    return { code, output, error, waits, clients, openings, closures };
  };
  try {
    await fn({ tmp, base, mailbox, ac, run });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function readBase<T>(base: string, fn: (store: Store) => T): T {
  const store = openStore(base);
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

const spawnProcess = (args: string[], env: NodeJS.ProcessEnv) =>
  spawnSync(process.execPath, ['src/intake/receive.ts', ...args], { cwd: APP, encoding: 'utf8', env });

const isOverview = (l: string | undefined) => /^\d+ mensajes, \d+ pedidos/.test(l ?? '');

test('CA-G21: argumentos inválidos imprimen el uso y salen con 1 sin crear la base', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  try {
    const base = join(tmp, 'b.sqlite');
    const cases = [
      ['--x'], ['pos'],
      ['--interval', '5'], ['--interval', '3601'], ['--interval', '1.5'],
      ['--once', '--interval', '60'],
      ['--import', '0'], ['--import', '501'], ['--import', '1.5'], ['--import', 'abc'],
      ['--base', ''], ['--interval', ''], ['--credentials', ''], ['--import', ''],
    ];
    for (const a of cases) {
      const r = spawnProcess(a, envWithoutGmail({ INTAKE_BASE: base }));
      assert.equal(r.status, 1, a.join(' '));
      assert.ok(r.stderr.includes(USAGE), a.join(' '));
      assert.equal(r.stdout, '', a.join(' '));
      assert.equal(existsSync(base), false, a.join(' '));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('CA-G22: sin base o sin credenciales sale con 1, nombra las variables y no crea la base', async () => {
  await withTest(async (p) => {
    const noBase = spawnProcess(['--once'], envWithoutGmail());
    assert.equal(noBase.status, 1);
    assert.match(noBase.stderr, /INTAKE_BASE/);
    assert.equal(noBase.stdout, '');

    const noCred = spawnProcess(['--once'], envWithoutGmail({ INTAKE_BASE: p.base }));
    assert.equal(noCred.status, 1);
    for (const v of ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN']) assert.ok(noCred.stderr.includes(v), v);
    assert.equal(existsSync(p.base), false);

    const path = join(p.tmp, 'gmail.json');
    writeFileSync(path, JSON.stringify({
      clientId: 'test-client-id', clientSecret: 'not-real-test-secret', refreshToken: 'not-real-test-refresh',
    }), { mode: 0o600 });
    chmodSync(path, 0o644);
    const r = await p.run(['--once', '--credentials', path], { env: { INTAKE_BASE: p.base } });
    assert.equal(r.code, 1);
    assert.equal(r.error.length, 1);
    assert.match(r.error[0] ?? '', /chmod 600/);
    assert.doesNotMatch(r.error[0] ?? '', /secreto-de-prueba-no-real/);
    assert.equal(r.clients, 0);
    assert.deepEqual(r.output, []);
    assert.equal(existsSync(p.base), false);
  });
});

test('CA-G23: --once imprime la línea de informe y el resumen del estado acumulado', async () => {
  await withTest(async (p) => {
    const r1 = await p.run(['--once']);
    assert.equal(r1.code, 0);
    assert.deepEqual(r1.error, []);
    assert.deepEqual(r1.waits, []);
    assert.equal(r1.output.length, 2);
    assert.equal(r1.output[0], 'gmail initial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos');
    assert.ok(r1.output[1]?.startsWith('0 mensajes, 0 pedidos'));

    for (const c of demo()) p.mailbox.add(c.id, c.content);
    p.mailbox.add('broken', broken);
    const r2 = await p.run(['--once']);
    assert.equal(r2.code, 0);
    assert.deepEqual(r2.error, []);
    const expected = readBase(p.base, (store) => {
      const result = store.readResult();
      return overview(buildReport({
        readMessages: result.requests.reduce((n, x) => n + x.messages.length, 0),
        readErrors: store.readReadErrors(),
        result,
        expected: null,
      }));
    });
    assert.deepEqual(r2.output, [
      'gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos',
      expected,
    ]);
    assert.ok(expected.startsWith('12 mensajes, '));
    assert.ok(expected.includes('gmail:broken: no_sender'));
  });
});

test('CA-G23: lineaInforme da el formato exacto para los cuatro modos y el tope', () => {
  const entries = (processed: number, already: number, errors: number): EntryResult[] => [
    ...Array.from({ length: processed }, (_, i): EntryResult => ({ kind: 'processed', sourceId: `p${i}@empresa.test`, requestId: 'PED-0001' })),
    ...Array.from({ length: already }, (_, i): EntryResult => ({ kind: 'already_processed', sourceId: `y${i}@empresa.test` })),
    ...Array.from({ length: errors }, (_, i): EntryResult => ({ kind: 'error', file: `gmail:e${i}`, reason: 'no_sender' })),
  ];
  const cases: [BatchReport, string][] = [
    [{ mode: 'initial', since: null, until: '1000', omitted: 0, hasMore: false, entries: [] },
      'gmail initial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos'],
    [{ mode: 'incremental', since: '1000', until: '1013', omitted: 0, hasMore: false, entries: entries(12, 0, 1) },
      'gmail incremental: historyId 1000 -> 1013; 13 leídos (12 procesados, 0 ya procesados, 1 errores), 0 omitidos'],
    [{ mode: 'resync', since: '1013', until: '1020', omitted: 1, hasMore: false, entries: entries(1, 12, 1) },
      'gmail resync: historyId 1013 -> 1020; 14 leídos (1 procesados, 12 ya procesados, 1 errores), 1 omitidos'],
    [{ mode: 'import', since: null, until: '1003', omitted: 0, hasMore: true, entries: entries(2, 0, 0) },
      'gmail import: historyId - -> 1003; 2 leídos (2 procesados, 0 ya procesados, 0 errores), 0 omitidos; tope alcanzado: puede haber más mensajes sin leer'],
  ];
  for (const [inf, line] of cases) assert.equal(reportLine(inf), line);
});

test('CA-G24: en bucle espera el intervalo, calla las vueltas sin novedades, reintenta errores transitorios y corta con los demás', async () => {
  for (const [extra, interval] of [[[], 60], [['--interval', '10'], 10]] as const) {
    await withTest(async (p) => {
      const r = await p.run([...extra], {
        onWait: (n) => {
          if (n === 1) p.mailbox.add('A', email('A'));
          if (n === 2) {
            p.mailbox.add('B', email('B', '10:05', 'sofia.paz@empresa.test'));
            p.mailbox.failIn = 'B';
            p.mailbox.error = () => new GmailError('network', null);
          }
          if (n === 3) p.mailbox.failIn = null;
          if (n === 5) p.ac.abort();
        },
      });
      assert.equal(r.code, 0);
      assert.deepEqual(r.error, [`Gmail: network; se reintenta en ${interval} s`]);
      assert.deepEqual(r.waits, Array(5).fill(interval * 1000));
      assert.equal(r.clients, 1);
      assert.equal(r.output.length, 7);
      assert.equal(r.output[0], 'gmail initial: historyId - -> 1000; 0 leídos (0 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      assert.equal(r.output[2], 'gmail incremental: historyId 1000 -> 1001; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      assert.equal(r.output[4], 'gmail incremental: historyId 1001 -> 1002; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos');
      for (const i of [1, 3, 5]) assert.ok(isOverview(r.output[i]), `línea ${i}`);
      assert.equal(r.output[6], CUT);
      assert.equal(readBase(p.base, (s) => s.readCursor(SOURCE)), '1002');
    });
  }

  await withTest(async (p) => {
    const r = await p.run([], {
      onWait: (n) => {
        if (n === 1) {
          p.mailbox.add('A', email('A'));
          p.mailbox.failIn = 'A';
          p.mailbox.error = () => new GmailError('permission', 403);
        }
        if (n > 1) p.ac.abort();   // red de seguridad: no debería llegar
      },
    });
    assert.equal(r.code, 1);
    assert.deepEqual(r.error, ['Gmail: permission (HTTP 403)']);
    assert.equal(r.waits.length, 1);
    assert.equal(r.output.length, 2);
    assert.equal(readBase(p.base, (s) => s.readCursor(SOURCE)), '1000');
  });
});

test('CA-G25: una señal durante la tanda o la espera corta con 0 sin guardar la tanda a medias', async () => {
  await withTest(async (p) => {
    const r = await p.run([], {
      onWait: (n) => {
        if (n === 1) p.mailbox.add('a', email('a'));
        if (n === 2) {
          for (const c of demo()) p.mailbox.add(c.id, c.content);
          p.mailbox.failIn = 'm07';
          p.mailbox.error = () => { p.ac.abort(); return new DOMException('cut', 'AbortError'); };
        }
        if (n > 2) throw new Error('no debería volver a esperar');
      },
    });
    assert.equal(r.code, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.output.length, 5);
    assert.equal(r.output.at(-1), CUT);
    readBase(p.base, (s) => {
      assert.equal(s.readCursor(SOURCE), '1001');
      assert.equal(s.readResult().requests.length, 1);
      assert.deepEqual(s.readReadErrors(), []);
    });
  });

  await withTest(async (p) => {
    const r = await p.run([], {
      onWait: () => { p.ac.abort(); throw p.ac.signal.reason; },
    });
    assert.equal(r.code, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.output.length, 3);
    assert.equal(r.output.at(-1), CUT);
    assert.equal(readBase(p.base, (s) => s.readCursor(SOURCE)), '1000');
  });
});

test('CA-G24, CA-G25: la base se abre una sola vez por proceso y se cierra al terminar, al cortar o ante un error', async () => {
  await withTest(async (p) => {
    const loop = await p.run([], {
      onWait: (n) => {
        if (n === 1) p.mailbox.add('a', email('a'));
        if (n === 3) p.ac.abort();
      },
    });
    assert.equal(loop.code, 0);
    assert.equal(loop.waits.length, 3);
    assert.deepEqual([loop.openings, loop.closures], [1, 1], 'bucle de varias vueltas cortado por señal');
  });

  await withTest(async (p) => {
    const once = await p.run(['--once']);
    assert.equal(once.code, 0);
    assert.deepEqual([once.openings, once.closures], [1, 1], '--once');
  });

  await withTest(async (p) => {
    const inWait = await p.run([], { onWait: () => { p.ac.abort(); throw p.ac.signal.reason; } });
    assert.equal(inWait.output.at(-1), CUT);
    assert.deepEqual([inWait.openings, inWait.closures], [1, 1], 'corte durante la espera');
  });

  await withTest(async (p) => {
    assert.equal((await p.run(['--once'])).code, 0);
    p.mailbox.add('a', email('a'));
    p.mailbox.failIn = 'a';
    p.mailbox.error = () => { p.ac.abort(); return new DOMException('cut', 'AbortError'); };
    const inBatch = await p.run([]);
    assert.equal(inBatch.output.at(-1), CUT);
    assert.deepEqual([inBatch.openings, inBatch.closures], [1, 1], 'corte durante la tanda');
  });

  await withTest(async (p) => {
    assert.equal((await p.run(['--once'])).code, 0);
    p.mailbox.add('a', email('a'));
    p.mailbox.failIn = 'a';
    p.mailbox.error = () => new GmailError('permission', 403);
    const error = await p.run([], { onWait: () => p.ac.abort() });
    assert.equal(error.code, 1);
    assert.deepEqual([error.openings, error.closures], [1, 1], 'error que corta');

    const noCred = await p.run(['--once'], { env: { INTAKE_BASE: p.base } });
    assert.equal(noCred.code, 1);
    assert.deepEqual([noCred.openings, noCred.closures], [0, 0], 'sin credenciales no se abre la base');
  });
});

test('CA-G26: con --once un error sale con 1 y solo muestra códigos; --import con cursor es error de uso', async () => {
  await withTest(async (p) => {
    assert.equal((await p.run(['--once'])).code, 0);

    p.mailbox.add('x', email('x'));
    p.mailbox.failIn = 'x';
    p.mailbox.error = () => new GmailError('network', null);
    const network = await p.run(['--once']);
    assert.equal(network.code, 1);
    assert.deepEqual(network.error, ['Gmail: network']);
    assert.deepEqual(network.output, []);
    assert.equal(readBase(p.base, (s) => s.readCursor(SOURCE)), '1000');

    p.mailbox.error = () => new TypeError('Asunto: NDA con Acme Logística S.A.');
    const odd = await p.run(['--once']);
    assert.equal(odd.code, 1);
    assert.deepEqual(odd.error, ['Error inesperado: TypeError']);
    assert.deepEqual(odd.output, []);

    p.mailbox.calls = [];
    const imported = await p.run(['--import', '5'], { onWait: () => p.ac.abort() });
    assert.equal(imported.code, 1);
    assert.deepEqual(imported.error, [new ImportWithCursor().message]);
    assert.deepEqual(imported.output, []);
    assert.deepEqual(imported.waits, []);
    assert.deepEqual(p.mailbox.calls, []);
  });

  await withTest(async (p) => {
    writeFileSync(p.base, 'texto plano de prueba, no es una base\n');
    const r = await p.run(['--once']);
    assert.equal(r.code, 1);
    assert.deepEqual(r.error, [`La base ${p.base} no es un archivo SQLite.`]);
    assert.equal(r.clients, 0);
  });
});

test('CA-G13: --import vale solo en la primera vuelta del bucle', async () => {
  await withTest(async (p) => {
    p.mailbox.add('a', email('a'));
    p.mailbox.add('b', email('b', '10:05'));
    p.mailbox.add('c', email('c', '10:10'));
    const r = await p.run(['--import', '2'], {
      onWait: (n) => {
        if (n === 1) p.mailbox.add('d', email('d', '10:15'));
        if (n === 2) p.ac.abort();
      },
    });
    assert.equal(r.code, 0);
    assert.deepEqual(r.error, []);
    assert.equal(r.output[0], 'gmail import: historyId - -> 1003; 2 leídos (2 procesados, 0 ya procesados, 0 errores), 0 omitidos; tope alcanzado: puede haber más mensajes sin leer');
    assert.equal(r.output[2], 'gmail incremental: historyId 1003 -> 1004; 1 leídos (1 procesados, 0 ya procesados, 0 errores), 0 omitidos');
    assert.equal(r.output.at(-1), CUT);
    assert.equal(r.output.length, 5);
  });
});
