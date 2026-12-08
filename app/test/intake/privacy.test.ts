import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readInbox } from '../../src/intake/inbox.ts';
import { evaluate } from '../../src/intake/evaluate.ts';
import { processInbox } from '../../src/intake/intake.ts';
import { overview } from '../../src/intake/overview.ts';
import { openStore } from '../../src/intake/store.ts';
import type { IncomingMessage, Report, IntakeResult } from '../../src/intake/types.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { eml } from './helpers.ts';
import { FakeMailbox, envWithoutGmail, mailboxFetch, fetchGoogle, browser } from './fake-mailbox.ts';
import { receive } from '../../src/intake/receive.ts';
import { createGmailClient } from '../../src/intake/sources/gmail-http.ts';
import { authorizeGmail } from '../../src/intake/authorize-gmail.ts';
import { runContinuous, PubSubError } from '../../src/intake/sources/gmail-notices.ts';
import { fakeClock, FakeSubscriber, TEST_TOPIC } from './fake-subscriber.ts';
import { createRound } from './test-round.ts';
import { APP, DEMO, SRC_INTAKE, TEST_INTAKE } from './test-paths.ts';

// CA-22: no sensitive string from the demo inbox (read from disk) shows up in the cross-cutting outputs.

async function files(folder: string, extension: string): Promise<string[]> {
  return (await readdir(join(DEMO, folder))).filter((n) => n.endsWith(extension)).sort();
}

async function sensitiveStrings(messages: readonly IncomingMessage[], result: IntakeResult) {
  const subjects = new Set<string>();
  const lines = new Set<string>();
  const attachments = new Set<string>();
  const base64 = new Set<string>();
  const values = new Set<string>();

  for (const m of messages) {
    if (m.subject !== undefined) subjects.add(m.subject);
    for (const line of m.body.split(/\r?\n/)) if (line.trim().length > 12) lines.add(line.trim());
    for (const a of m.attachments) attachments.add(a.name);
  }
  // Text of the rejected chat (c08): it does not go through readInbox, so it is taken from the raw file.
  const c08 = JSON.parse(await readFile(join(DEMO, 'chat', 'c08.json'), 'utf8')) as { text: string };
  lines.add(c08.text.trim());
  for (const name of await files('chat', '.json')) {
    const chat = JSON.parse(await readFile(join(DEMO, 'chat', name), 'utf8')) as {
      attachments?: { contentBase64: string }[];
    };
    for (const a of chat.attachments ?? []) base64.add(a.contentBase64);
  }
  for (const name of await files('email', '.eml')) {
    for (const line of (await readFile(join(DEMO, 'email', name), 'latin1')).split(/\r?\n/)) {
      if (/^[A-Za-z0-9+/=]{16,}$/.test(line)) base64.add(line);
    }
  }
  for (const p of result.requests) for (const v of Object.values(p.fields)) values.add(v);

  const lists = { subjects, lines, attachments, base64, values };
  for (const [name, list] of Object.entries(lists)) assert.ok(list.size > 0, `list ${name} must not be empty`);
  return lists;
}

test('CA-22: no sensitive string from disk shows up in events, errors, evaluation or overview', async () => {
  const { messages, errors, expected } = await readInbox(DEMO);
  assert.ok(expected);
  const result = processInbox(messages);
  const report: Report = {
    readMessages: messages.length,
    readErrors: errors,
    ...result,
    evaluation: evaluate(result, errors, expected),
  };

  const lists = await sensitiveStrings(messages, result);

  const outputs = {
    events: JSON.stringify(report.events),
    readErrors: JSON.stringify(report.readErrors),
    evaluation: JSON.stringify(report.evaluation),
    overview: overview(report),
  };
  for (const [output, text] of Object.entries(outputs)) {
    assert.ok(text.length > 2, `${output} must not be empty`);
    for (const [name, list] of Object.entries(lists)) {
      for (const s of list) assert.ok(!text.includes(s), `${output} leaks ${name}: ${s}`);
    }
  }
});

test('CA-S18: the events and read_errors rows of the database contain no sensitive strings', async () => {
  const { messages, errors } = await readInbox(DEMO);
  const result = processInbox(messages);
  const lists = await sensitiveStrings(messages, result);
  const folder = await mkdtemp(join(tmpdir(), 'store-'));
  try {
    const path = join(folder, 'base.sqlite');
    const store = openStore(path);
    const db = new DatabaseSync(path);
    try {
      store.processNew({ messages, errors });
      const outputs: Record<string, string> = {
        events: JSON.stringify(db.prepare('SELECT * FROM events ORDER BY position').all()),
        read_errors: JSON.stringify(db.prepare('SELECT * FROM read_errors ORDER BY position').all()),
        readReadErrors: JSON.stringify(store.readReadErrors()),
      };
      for (const [output, text] of Object.entries(outputs)) {
        assert.ok(text.length > 2, `${output} must not be empty`);
        for (const [name, list] of Object.entries(lists)) {
          for (const s of list) assert.ok(!text.includes(s), `${output} leaks ${name}: ${s}`);
        }
      }
    } finally {
      db.close();
      store.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('CA-G28: the output and errors of receive contain no sensitive strings, credentials or the access token', async () => {
  const emails = (await readInbox(DEMO)).messages.filter((m) => m.channel === 'email');
  const m01 = emails.find((m) => m.sourceId === 'm01@empresa.test');
  assert.ok(m01?.subject);
  const snippet = m01.subject;
  const lineM01 = m01.body.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 12);
  assert.ok(lineM01);
  const unreadableSubject = 'Revision reservada del contrato marco de prueba';
  const unreadableBody = 'Linea reservada del cuerpo del mail ilegible de prueba';
  const unreadable = eml(   // no From => no_sender
    ['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <ilegible@empresa.test>', `Subject: ${unreadableSubject}`],
    unreadableBody);
  const credentials = ['test-client-id', 'not-real-test-secret', 'not-real-test-refresh', 'not-real-test-access'];

  const folder = await mkdtemp(join(tmpdir(), 'gmail-'));
  try {
    const base = join(folder, 'b.sqlite');
    const mailbox = new FakeMailbox();
    const texts: string[] = [];
    const run = async (failures?: Response[]) => {
      const error: string[] = [];
      const code = await receive(['--once'], {
        env: { INTAKE_BASE: base, GMAIL_CLIENT_ID: credentials[0], GMAIL_CLIENT_SECRET: credentials[1], GMAIL_REFRESH_TOKEN: credentials[2] },
        output: (t) => { texts.push(t); },
        error: (t) => { texts.push(t); error.push(t); },
        createClient: (cred, signal) => createGmailClient(cred, {
          fetch: mailboxFetch(mailbox, failures === undefined ? { snippet } : { snippet, failures }), wait: async () => {}, signal,
        }),
      });
      return { code, error };
    };

    assert.deepEqual(await run(), { code: 0, error: [] });
    for (const name of (await readdir(join(DEMO, 'email'))).filter((n) => n.endsWith('.eml')).sort()) {
      mailbox.add(name.replace('.eml', ''), await readFile(join(DEMO, 'email', name)));
    }
    mailbox.add('unreadable', unreadable);
    assert.deepEqual(await run(), { code: 0, error: [] });
    const body500 = JSON.stringify({ error: { code: 500, message: lineM01 } });
    const failures = Array.from({ length: 5 }, () => new Response(body500, { status: 500 }));
    assert.deepEqual(await run(failures), { code: 1, error: ['Gmail: quota_or_server (HTTP 500)'] });

    const text = texts.join('\n');
    assert.ok(text.includes('gmail incremental: historyId 1000 -> 1013; 13 read (12 processed'), 'the second run prints its report');
    assert.ok(text.includes('gmail:unreadable: no_sender'));
    const store = openStore(base);
    let lists: Record<string, Set<string>>;
    try {
      lists = await sensitiveStrings(emails, store.readResult());
    } finally {
      store.close();
    }
    lists = { ...lists, unreadable: new Set([unreadableSubject, unreadableBody]), snippet: new Set([snippet]), credentials: new Set(credentials) };
    for (const [name, list] of Object.entries(lists)) {
      for (const s of list) assert.ok(!text.includes(s), `receive leaks ${name}: ${s}`);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('CA-G30: src/ and test/ have no real Google secret prefixes, sources/ and paths.ts do not use console, and gmail.ts does not load node:sqlite', () => {
  const read = (rel: string) => readFileSync(join(SRC_INTAKE, rel), 'utf8');
  const prefixes = ['ya' + '29.', '1/' + '/0', 'GOC' + 'SPX-', '.apps.google' + 'usercontent.com'];
  let reviewed = 0;
  for (const [folder, root] of [['src', SRC_INTAKE], ['test', TEST_INTAKE]] as const) {
    for (const rel of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!rel.endsWith('.ts')) continue;
      reviewed += 1;
      const source = readFileSync(join(root, rel), 'utf8');
      for (const p of prefixes) assert.ok(!source.includes(p), `${folder}/${rel} contains ${p}`);
    }
  }
  assert.ok(reviewed > 20);

  const sources = readdirSync(join(SRC_INTAKE, 'sources')).filter((f) => f.endsWith('.ts')).map((f) => join('sources', f));
  assert.ok(sources.includes(join('sources', 'gmail.ts')));
  for (const f of [...sources, 'paths.ts']) assert.doesNotMatch(read(f), /\bconsole\./, f);

  const gmail = read(join('sources', 'gmail.ts'));
  assert.ok(!gmail.includes('node:sqlite'));
  const withStore = gmail.split('\n').filter((l) => l.includes('store.ts'));
  assert.ok(withStore.length > 0);
  for (const l of withStore) assert.ok(l.startsWith('import type'), l);
});

test('CA-G29: the output of authorize-gmail does not contain the refresh token, the code, the client secret or the access token', async () => {
  const secrets = ['not-real-test-refresh', 'test-code', 'not-real-test-secret', 'not-real-test-access'];
  const folder = await mkdtemp(join(tmpdir(), 'gmail-'));
  try {
    const texts: string[] = [];
    const run = (exchangeStatus: number) => authorizeGmail(['--account', 'legales@empresa.test', '--credentials', join(folder, 'gmail.json')], {
      env: { GMAIL_CLIENT_ID: 'test-client-id', GMAIL_CLIENT_SECRET: 'not-real-test-secret' },
      output: (t) => {
        texts.push(t);
        if (t.startsWith('https://accounts.google.com/')) void browser(t);
      },
      error: (t) => { texts.push(t); },
      fetch: fetchGoogle({ exchange: { status: exchangeStatus } }),
      wait: 2000,
    });
    assert.equal(await run(200), 0);
    assert.equal(await run(400), 1);
    const text = texts.join('\n');
    assert.ok(text.includes('Authorization saved to'));
    assert.ok(text.includes('Authorization failed: rejected_exchange'));
    for (const s of secrets) assert.ok(!text.includes(s), `authorize-gmail leaks ${s}`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('CA-G31: the Gmail tests use only @empresa.test addresses and spawns do not inherit GMAIL_ variables', () => {
  const test = fileURLToPath(new URL('.', import.meta.url));
  const files = ['fake-mailbox.ts', ...['paths', 'credentials', 'gmail', 'gmail-http', 'gmail.e2e', 'receive', 'oauth', 'authorize-gmail']
    .map((n) => `${n}.test.ts`)];
  for (const a of files) {
    const addresses = readFileSync(join(test, a), 'utf8').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    // The domain is case-insensitive: CA-G2 uses Legales@Empresa.test on purpose.
    for (const d of addresses) assert.ok(d.toLowerCase().endsWith('@empresa.test'), `${a}: ${d}`);
  }

  const previous = { GMAIL_TEST: process.env.GMAIL_TEST, INTAKE_BASE: process.env.INTAKE_BASE };
  process.env.GMAIL_TEST = 'test-value';
  process.env.INTAKE_BASE = join(tmpdir(), 'test-gmail-base.sqlite');
  try {
    const env = envWithoutGmail();
    assert.ok(!('GMAIL_TEST' in env));
    assert.ok(!('INTAKE_BASE' in env));
    assert.ok(Object.keys(env).length > 0);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  for (const a of ['receive.test.ts', 'authorize-gmail.test.ts']) {
    const source = readFileSync(join(test, a), 'utf8');
    assert.ok(source.includes('envWithoutGmail('), a);
    assert.ok(!source.includes('...process.env'), a);
    for (const line of source.split('\n')) assert.ok(!(line.includes('spawnSync') && line.includes('process.env')), `${a}: ${line}`);
  }
});

test('CA-P16: gmail-notices.ts opens no listeners and imports no server modules or oauth.ts', () => {
  const rel = join('src', 'intake', 'sources', 'gmail-notices.ts');
  const source = readFileSync(join(APP, rel), 'utf8');
  assert.doesNotMatch(source, /from 'node:(http|https|http2|net|tls|dgram)'/, rel);
  assert.doesNotMatch(source, /\.listen\(/, rel);
  assert.doesNotMatch(source, /from '[^']*oauth\.ts'/, rel);
});

test('CA-P20: the output and errors of the loop contain no content, addresses, ackIds, resource names or credentials', async () => {
  const emails = (await readInbox(DEMO)).messages.filter((m) => m.channel === 'email');
  const m01 = emails.find((m) => m.sourceId === 'm01@empresa.test');
  assert.ok(m01?.subject);
  const snippet = m01.subject;
  const lineM01 = m01.body.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 12);
  assert.ok(lineM01);
  const unreadableSubject = 'Revision reservada del contrato marco de prueba';
  const unreadableBody = 'Linea reservada del cuerpo del mail ilegible de prueba';
  const unreadable = eml(   // no From => no_sender
    ['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <ilegible@empresa.test>', `Subject: ${unreadableSubject}`],
    unreadableBody);
  const [clientId, clientSecret, refreshToken] = ['test-client-id', 'not-real-test-secret', 'not-real-test-refresh'] as const;
  const gmail = [clientId, clientSecret, refreshToken, 'not-real-test-access'];
  const resources = ['test-project', 'test-topic'];
  const addresses = ['legales@empresa.test', 'sofia.paz@empresa.test'];

  const folder = await mkdtemp(join(tmpdir(), 'notices-'));
  try {
    const base = join(folder, 'b.sqlite');
    const mailbox = new FakeMailbox();
    const their = new FakeSubscriber();
    const clock = fakeClock();
    const ac = new AbortController();
    their.beforePull = (n) => {
      if (n === 1) {
        for (const name of readdirSync(join(DEMO, 'email')).filter((a) => a.endsWith('.eml')).sort()) {
          mailbox.add(name.replace('.eml', ''), readFileSync(join(DEMO, 'email', name)));
        }
        mailbox.add('unreadable', unreadable);
        their.publish({ historyId: '1013' });
        their.publish({ historyId: '1014', emailAddress: 'sofia.paz@empresa.test' });
        their.publish({ raw: '!!!' });
      }
      if (n === 2) their.failures.pull.push(new PubSubError('quota_or_server', 500));
      if (n === 3) ac.abort();
    };
    const output: string[] = [];
    const error: string[] = [];
    const fnOutput = (t: string) => { output.push(t); };
    const errorFn = (t: string) => { error.push(t); };
    const live = openStore(base);
    try {
      const sync = createRound({
        client: createGmailClient({ clientId, clientSecret, refreshToken }, {
          fetch: mailboxFetch(mailbox, { snippet }), wait: async () => {}, signal: ac.signal,
        }),
        destination: live, output: fnOutput, error: errorFn, signal: ac.signal, seconds: 10,
      });
      await runContinuous({
        topic: TEST_TOPIC, intervalMs: 10_000, subscriber: their, watch: mailbox, sync,
        now: clock.now, wait: clock.wait, output: fnOutput, error: errorFn, signal: ac.signal,
      });
    } finally {
      live.close();
    }
    assert.deepEqual(error, ['Pub/Sub: quota_or_server (HTTP 500); retrying in 10 s']);
    for (const line of [
      'watch: valid until 2026-12-13T10:00:00.000Z',
      'notices: 1 received (max historyId 1013)',
      'notices: 1 ignored (other_account)',
      'notices: 1 ignored (unreadable)',
    ]) assert.ok(output.includes(line), line);
    // The test round does not print the overview (which has the unreadable email's key): the report only counts the error.
    assert.ok(output.includes('gmail incremental: historyId 1000 -> 1013; 13 read (12 processed, 0 already processed, 1 errors), 0 skipped'));
    assert.deepEqual(their.acks, [['test-ack-1', 'test-ack-2', 'test-ack-3']]);

    const text = [...output, ...error].join('\n');
    const store = openStore(base);
    let lists: Record<string, Set<string>>;
    try {
      lists = await sensitiveStrings(emails, store.readResult());
    } finally {
      store.close();
    }
    lists = {
      ...lists,
      unreadable: new Set([unreadableSubject, unreadableBody]), snippet: new Set([snippet]),
      addresses: new Set(addresses), identifiers: new Set(['test-ack-']),
      resources: new Set(resources), credentials: new Set(gmail),
    };
    for (const [name, list] of Object.entries(lists)) {
      for (const s of list) assert.ok(!text.includes(s), `continuous mode leaks ${name}: ${s}`);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('CA-P21: the notices tests use only @empresa.test addresses, write no private keys and use no network', () => {
  const test = TEST_INTAKE;
  const fresh = ['gmail-notices.test.ts', 'gmail-notices.e2e.test.ts', 'fake-subscriber.ts', 'test-round.ts'];
  for (const a of fresh) {
    const source = readFileSync(join(test, a), 'utf8');
    for (const d of source.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []) assert.ok(d.toLowerCase().endsWith('@empresa.test'), `${a}: ${d}`);
    assert.doesNotMatch(source, /from 'node:(http|https|net)'/, a);
    assert.doesNotMatch(source, /(^|[^\w.])fetch\(/m, `${a} calls global fetch`);
  }
  const e2e = readFileSync(join(test, 'gmail-notices.e2e.test.ts'), 'utf8');
  assert.ok(e2e.includes('demo('));
  assert.ok(e2e.includes('fake-mailbox.ts'));

  const key = ['PRIVATE', 'KEY-----'].join(' ');
  let reviewed = 0;
  for (const [folder, root] of [['src', SRC_INTAKE], ['test', TEST_INTAKE]] as const) {
    for (const rel of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!rel.endsWith('.ts')) continue;
      reviewed += 1;
      assert.ok(!readFileSync(join(root, rel), 'utf8').includes(key), `${folder}/${rel} writes a private key`);
    }
  }
  assert.ok(reviewed > 20);
});

test('CA-P22: package.json adds no dependencies and src/ imports no Google SDK or @google-cloud', () => {
  const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')) as Record<string, unknown>;
  assert.deepEqual(pkg['dependencies'], { 'postal-mime': '4.2.1' });
  assert.deepEqual(pkg['devDependencies'], { typescript: '7.0.2', '@types/node': '26.6.11' });
  assert.deepEqual(pkg['engines'], { node: '>=26' });
  const scripts = pkg['scripts'] as Record<string, string>;
  assert.equal(scripts['demo-intake'], 'node src/intake/cli.ts src/intake/fixtures/demo-inbox');
  assert.equal(scripts['receive'], 'node src/intake/receive.ts');
  assert.equal(scripts['authorize-gmail'], 'node src/intake/authorize-gmail.ts');
  const sdk = /['"](googleapis|google-auth-library|@google-cloud\/[^'"]*)(\/[^'"]*)?['"]/;
  let reviewed = 0;
  for (const rel of readdirSync(SRC_INTAKE, { recursive: true, encoding: 'utf8' })) {
    if (!rel.endsWith('.ts')) continue;
    reviewed += 1;
    assert.doesNotMatch(readFileSync(join(SRC_INTAKE, rel), 'utf8'), sdk, rel);
  }
  assert.ok(reviewed > 10);
});
