import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { message } from './helpers.ts';
import { TEST_INTAKE } from './test-paths.ts';
import type { IncomingMessage, Request } from '../../src/intake/types.ts';
import { processInbox } from '../../src/intake/intake.ts';
import {
  openStore, BaseIncompatible, resolveBasePath, InvalidBasePath, VARIABLE_BASE,
} from '../../src/intake/store.ts';

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test';
const M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const at = (h: number, min = 0) => new Date(Date.UTC(2026, 10, 16, h, min)).toISOString();

const tmpRoot = mkdtempSync(join(tmpdir(), 'store-'));
after(() => rmSync(tmpRoot, { recursive: true, force: true }));
let n = 0;
const fresh = () => join(tmpRoot, `base-${(n += 1)}.sqlite`);

const m01 = (extra: Partial<IncomingMessage> = {}) =>
  message({ sourceId: 'nda-acme@empresa.test', sender: L, receivedAt: at(13), body: M01, ...extra });
const m02 = (extra: Partial<IncomingMessage> = {}) =>
  message({ sender: L, receivedAt: at(13, 30), body: M02, ...extra });

const TABLES = ['messages', 'message_words', 'requests', 'request_attachments', 'merges', 'possible_duplicates', 'referrals', 'events', 'read_errors', 'cursors'];

function dump(path: string): string {
  const db = new DatabaseSync(path);
  try {
    return JSON.stringify(TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  } finally {
    db.close();
  }
}

test('CA-S1: resolveBasePath uses the argument, then INTAKE_BASE; with no path, an empty one or :memory: it throws InvalidBasePath', () => {
  assert.equal(resolveBasePath('/x/a.sqlite', { [VARIABLE_BASE]: '/x/b.sqlite' }), '/x/a.sqlite');
  assert.equal(resolveBasePath(undefined, { [VARIABLE_BASE]: '/x/b.sqlite' }), '/x/b.sqlite');
  assert.throws(() => resolveBasePath(undefined, {}), (e: Error) => e instanceof InvalidBasePath && e.message.includes('INTAKE_BASE'));
  assert.throws(() => resolveBasePath(undefined, { [VARIABLE_BASE]: '' }), InvalidBasePath);
  assert.throws(() => resolveBasePath('', {}), InvalidBasePath);
  assert.throws(() => resolveBasePath(':memory:', {}), InvalidBasePath);
  assert.throws(() => resolveBasePath(undefined, { [VARIABLE_BASE]: ':memory:' }), InvalidBasePath);
});

test('CA-S2: openStore rejects paths inside the repo (also through a link) or in a missing folder, without creating the file', () => {
  const link = join(tmpRoot, 'link-test');
  assert.ok(existsSync(TEST_INTAKE));
  symlinkSync(TEST_INTAKE, link);
  const cases = [
    join(TEST_INTAKE, '..', 'status.sqlite'),
    join(fileURLToPath(new URL('../../../', import.meta.url)), 'status-root.sqlite'),
    join(link, 'b.sqlite'),
    join(tmpRoot, 'no-exists', 'b.sqlite'),
  ];
  for (const path of cases) {
    assert.throws(() => openStore(path), InvalidBasePath, path);
    assert.equal(existsSync(path), false, path);
  }
});

test('CA-S2: a dangling symbolic link into the repo is rejected without creating the target file', () => {
  const destination = join(TEST_INTAKE, '..', `dangling-${process.pid}.sqlite`);
  const dir = mkdtempSync(join(tmpRoot, 'dangling-'));
  const link = join(dir, 'base.sqlite');
  symlinkSync(destination, link);
  try {
    assert.throws(() => openStore(link), InvalidBasePath);
    assert.equal(existsSync(destination), false);
  } finally {
    rmSync(destination, { force: true });
  }
});

test('CA-S2: a relative path resolves against the cwd', () => {
  const tmp = mkdtempSync(join(tmpRoot, 'cwd-'));
  const before = process.cwd();
  process.chdir(tmp);
  try {
    const s = openStore('rel.sqlite');
    s.close();
  } finally {
    process.chdir(before);
  }
  assert.ok(existsSync(join(tmp, 'rel.sqlite')));
});

test('CA-S3: new database with mode 0600, user_version 4 and the 10 tables; reopening keeps result, errors and cursors', () => {
  const path = fresh();
  const s = openStore(path);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const other = new DatabaseSync(path);
  assert.equal(other.prepare('PRAGMA user_version').get()?.['user_version'], 4);
  const names = other.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map((f) => f['name']).sort();
  other.close();
  assert.deepEqual(names, [...TABLES].sort());
  assert.equal(JSON.stringify(s.readResult()), JSON.stringify(processInbox([])));
  assert.deepEqual(s.readReadErrors(), []);
  assert.equal(s.readCursor('gmail'), null);

  s.processNew({
    messages: [m01(), m02({ sourceId: 'm02@empresa.test' })],
    errors: [{ file: 'chat/c08.json', reason: 'unknown_author' }],
    cursors: { gmail: 'h1' },
  });
  const result = JSON.stringify(s.readResult());
  assert.equal(JSON.parse(result).requests.length, 2);
  s.close();

  const r = openStore(path);
  try {
    assert.equal(JSON.stringify(r.readResult()), result);
    assert.deepEqual(r.readReadErrors(), [{ file: 'chat/c08.json', reason: 'unknown_author' }]);
    assert.equal(r.readCursor('gmail'), 'h1');
  } finally {
    r.close();
  }
});

test('CA-S4: an unknown user_version, foreign tables or a non-SQLite file throw BaseIncompatible without changing the file', () => {
  const version = fresh();
  let db = new DatabaseSync(version);
  db.exec('PRAGMA user_version = 99');
  db.close();
  const foreign = fresh();
  db = new DatabaseSync(foreign);
  db.exec('CREATE TABLE other(x)');
  db.close();
  const flat = fresh();
  writeFileSync(flat, 'esto no es una base sqlite, es texto plano\n'.repeat(10));
  for (const path of [version, foreign, flat]) {
    const before = readFileSync(path);
    assert.throws(() => openStore(path), BaseIncompatible, path);
    assert.deepEqual(readFileSync(path), before, path);
  }
});

test('CA-S4: requests with non-contiguous IDs throw BaseIncompatible on processing and the database does not change', () => {
  const path = fresh();
  const s = openStore(path);
  try {
    s.processNew({ messages: [m01(), m02()] });
    const other = new DatabaseSync(path);
    other.exec("UPDATE requests SET id = 'P-0009' WHERE id = 'P-0002'");
    other.close();
    const before = dump(path);
    assert.throws(() => s.processNew({ messages: [m02({ receivedAt: at(15) })] }), BaseIncompatible);
    assert.equal(dump(path), before);
    assert.equal(JSON.parse(before)[0].length, 2);
    assert.equal(s.readResult().requests.length, 2);
  } finally {
    s.close();
  }
});

test('CA-S7: a sourceId repeated in the batch or already saved gives already_processed and adds no rows', () => {
  const path = fresh();
  const s = openStore(path);
  try {
    const a = m01();
    const r1 = s.processNew({ messages: [a, { ...a }] });
    assert.deepEqual(r1, [
      { kind: 'processed', sourceId: a.sourceId, requestId: 'P-0001' },
      { kind: 'already_processed', sourceId: a.sourceId },
    ]);
    const before = dump(path);
    const r2 = s.processNew({ messages: [a] });
    assert.deepEqual(r2, [{ kind: 'already_processed', sourceId: a.sourceId }]);
    assert.equal(dump(path), before);
  } finally {
    s.close();
  }
});

test('CA-S8: after reopening, the next request is P-0003 and a referred request is not referred again', () => {
  const path = fresh();
  let s = openStore(path);
  s.processNew({ messages: [m01(), m02()] });
  s.close();
  s = openStore(path);
  try {
    const before = s.readResult();
    assert.equal(before.referrals.length, 2);
    const resp = message({ sender: L, receivedAt: at(16), sourceThread: ['nda-acme@empresa.test'], body: 'Gracias' });
    const fresh = message({ sender: MR, receivedAt: at(17), body: 'NDA con Beta Transportes S.A. para evaluar una alianza de transporte' });
    const r = s.processNew({ messages: [resp, fresh] });
    assert.deepEqual(r.map((x) => x.kind === 'processed' && x.requestId), ['P-0001', 'P-0003']);
    const after = s.readResult();
    assert.equal(after.referrals.filter((d) => d.requestId === 'P-0001').length, 1);
    assert.equal(after.events.filter((ev) => ev.requestId === 'P-0001' && ev.action === 'referred_to_triage').length, 1);
    assert.deepEqual(after.referrals.slice(0, 2), before.referrals);
  } finally {
    s.close();
  }
});

test('CA-S9: thread, ID in subject and duplicate associate with requests from an earlier batch', () => {
  const cases: [string, IncomingMessage, string][] = [
    ['thread', message({ sender: L, receivedAt: at(14), sourceThread: ['nda-acme@empresa.test'], body: 'Gracias' }), 'thread'],
    ['id_in_subject', message({ sender: L, receivedAt: at(14), subject: 'Consulta P-0001', body: 'Una duda' }), 'id_in_subject'],
    ['duplicate', message({ channel: 'chat', sender: MR, receivedAt: at(14), body: C01 }), 'duplicate'],
  ];
  for (const [name, second, reason] of cases) {
    const s = openStore(fresh());
    try {
      s.processNew({ messages: [m01()] });
      s.processNew({ messages: [second] });
      const r = s.readResult();
      assert.equal(r.requests.length, 1, name);
      assert.equal(r.merges.at(-1)?.reason, reason, name);
      assert.equal(r.merges.at(-1)?.requestId, 'P-0001', name);
    } finally {
      s.close();
    }
  }
});

test('CA-S11: a message dated before the last processed one merges as a duplicate into a saved request and its events carry its receivedAt', () => {
  const s = openStore(fresh());
  try {
    s.processNew({ messages: [m01()] });
    const chat = message({ channel: 'chat', sourceId: 'chat:c01', sender: MR, receivedAt: at(12, 30), body: C01 });
    s.processNew({ messages: [chat] });
    const r = s.readResult();
    assert.equal(r.requests.length, 1);
    assert.equal(r.merges.at(-1)?.reason, 'duplicate');
    assert.equal(r.merges.at(-1)?.requestId, 'P-0001');
    const actions = r.events.filter((x) => x.at === at(12, 30)).map((x) => x.action);
    assert.ok(actions.includes('message_associated'));
    assert.ok(actions.includes('requester_added'));
    assert.deepEqual(r.requests[0]?.messages, ['nda-acme@empresa.test', 'chat:c01']);
  } finally {
    s.close();
  }
});

test('CA-S11: the original of a thread that arrives after its reply is not associated backwards', () => {
  const s = openStore(fresh());
  try {
    const resp = message({ sender: L, receivedAt: at(14), sourceThread: ['nda-acme@empresa.test'], body: 'Plazo: 6 meses' });
    s.processNew({ messages: [resp] });
    s.processNew({ messages: [m01()] });
    const r = s.readResult();
    assert.equal(r.requests.length, 2);
    assert.equal(r.merges.length, 0);
  } finally {
    s.close();
  }
});

test('CA-S12: read errors are recorded once, come out as error after the messages, and a batch with only errors saves the cursor', () => {
  const s = openStore(fresh());
  try {
    const e = { file: 'chat/c08.json', reason: 'unknown_author' } as const;
    const a = m01();
    const r1 = s.processNew({ messages: [a], errors: [e] });
    assert.deepEqual(r1, [{ kind: 'processed', sourceId: a.sourceId, requestId: 'P-0001' }, { kind: 'error', ...e }]);
    const r2 = s.processNew({ messages: [], errors: [e], cursors: { demo: 'x' } });
    assert.deepEqual(r2, [{ kind: 'error', ...e }]);
    assert.deepEqual(s.readReadErrors(), [e]);
    assert.equal(s.readCursor('demo'), 'x');
    const z = { file: 'chat/z.json', reason: 'unknown_author' } as const;
    const b = { file: 'chat/a.json', reason: 'unknown_author' } as const;
    s.processNew({ messages: [], errors: [z, b] });
    assert.deepEqual(s.readReadErrors(), [e, z, b]);
  } finally {
    s.close();
  }
});

test('CA-S13: readCursor gives null with no value; cursors are saved with the batch, overwritten, kept per source and persist on reopen', () => {
  const path = fresh();
  let s = openStore(path);
  assert.equal(s.readCursor('gmail'), null);
  s.processNew({ messages: [m01()], cursors: { gmail: 'a', chat: 'z' } });
  s.processNew({ messages: [], cursors: { gmail: 'b' } });
  assert.equal(s.readCursor('gmail'), 'b');
  assert.equal(s.readCursor('chat'), 'z');
  assert.equal(s.readCursor('other'), null);
  s.close();
  s = openStore(path);
  try {
    assert.equal(s.readCursor('gmail'), 'b');
    assert.equal(s.readCursor('chat'), 'z');
  } finally {
    s.close();
  }
});

test('CA-S14: an exception from the core leaves the database unchanged, is rethrown and the store stays usable', () => {
  const path = fresh();
  const s = openStore(path);
  try {
    const good = [m01(), m02()];
    const bad = message({ sender: L, receivedAt: at(20), attachments: null as never, body: 'x' });
    assert.throws(() => s.processNew({ messages: [...good, bad], cursors: { demo: 'a' } }));
    const db = new DatabaseSync(path);
    assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get()?.['n'], 0);
    db.close();
    assert.equal(s.readCursor('demo'), null);
    const r = s.processNew({ messages: good });
    assert.deepEqual(r.map((x) => x.kind), ['processed', 'processed']);
  } finally {
    s.close();
  }
});

test('CA-S15: with another active writer processNew fails without writing and works afterwards', () => {
  const path = fresh();
  const s = openStore(path);
  try {
    const batch = { messages: [m01()] };
    const other = new DatabaseSync(path);
    other.exec('BEGIN IMMEDIATE');
    try {
      assert.throws(() => s.processNew(batch), { errcode: 5 });
    } finally {
      other.exec('ROLLBACK');
      other.close();
    }
    assert.equal(s.readResult().requests.length, 0);
    assert.deepEqual(s.processNew(batch).map((x) => x.kind), ['processed']);
  } finally {
    s.close();
  }
});

test('deliver: after the COMMIT it gets each request the batch created or changed, once and in its final state; already processed ones are not delivered', () => {
  const store = openStore(':memory:');
  const delivered: Request[] = [];
  const incomplete = message({ sourceId: 'o@empresa.test', sender: L, receivedAt: at(9), body: 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Para tener las oficinas limpias' });
  const resp = message({ sourceId: 'r@empresa.test', sender: L, receivedAt: at(10), sourceThread: ['o@empresa.test'], body: 'Plazo: 6 meses' });
  store.processNew({ messages: [incomplete, resp, m01()] }, (p) => { delivered.push(p); });
  assert.deepEqual(delivered.map((p) => [p.id, p.status]), [['P-0001', 'received'], ['P-0002', 'received']]);
  assert.deepEqual(delivered[0]?.messages, ['o@empresa.test', 'r@empresa.test']);
  delivered.length = 0;
  store.processNew({ messages: [resp] }, (p) => { delivered.push(p); });
  assert.deepEqual(delivered, []);
  assert.doesNotThrow(() => store.processNew({ messages: [m01({ sourceId: 'x@empresa.test' })] }));   // without deliver, as before
  store.close();
});
