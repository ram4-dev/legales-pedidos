import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { SIGNATURE_HEADER, FIELDS_PATH, EVENTS_PATH, PEOPLE_PATH, signRequest, permissionsEventRead, fieldResponse, peopleResponse } from '../../contract/src/index.ts';
import { SUMMARIES, TEST_SECRET, fictitiousDeps, readSigned, launch, request, ask } from './helpers.ts';

const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const BODY_404 = '{"error":"not found"}';

// The real process with only PORT and SERVICES_SECRET: it does not know app, app asks it.
test('npm start with the secret starts, prints the URL, decides through /internal/permissions/fields and serves its events; the secret and signatures never leak', async () => {
  const child = spawn(process.execPath, [MAIN], { env: { ...process.env, PORT: '0', SERVICES_SECRET: TEST_SECRET }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const exited = new Promise<void>((resolve) => { child.once('exit', () => { resolve(); }); });
  try {
    const port = await new Promise<number>((resolve, reject) => {
      child.stdout.on('data', (t: Buffer) => {
        stdout += t.toString('utf8');
        const m = /^permissions-api listening on http:\/\/127\.0\.0\.1:(\d+)\n/.exec(stdout);
        if (m !== null) resolve(Number(m[1]));
      });
      child.once('exit', () => { reject(new Error('exited before listening')); });
    });
    const fields = async (user: string, requestId: string, summary: unknown): Promise<unknown> =>
      fieldResponse(JSON.parse((await ask(port, FIELDS_PATH, { user, requestId, summary })).body))?.fields;
    assert.deepEqual(await fields('ana', 'P-0003', SUMMARIES.in_triage), ['status', 'assignee', 'missing']);
    assert.deepEqual(await fields('beto', 'P-0003', SUMMARIES.in_triage), []);
    assert.deepEqual(await fields('beto', 'P-9999', null), []);
    const people = peopleResponse(JSON.parse((await readSigned(port, PEOPLE_PATH)).body));
    assert.ok(people !== undefined && people.people.some((p) => p.id === 'carla' && p.role === 'legal'));
    const publicDir = await request(port, { path: '/requests/P-0003/status', headers: { 'x-user': 'ana' } });
    assert.deepEqual([publicDir.status, publicDir.body], [404, BODY_404]);
    const signature = await signRequest(TEST_SECRET, 'GET', EVENTS_PATH);
    const raw = await request(port, { path: EVENTS_PATH, headers: { [SIGNATURE_HEADER]: signature } });
    const l = permissionsEventRead(JSON.parse(raw.body));
    assert.ok(l?.kind === 'ok');
    assert.deepEqual(l.events.map((h) => ('requestId' in h ? [h.requestId, h.user, h.action] : [])), [
      ['P-0003', 'ana', 'access_allowed'], ['P-0003', 'beto', 'access_denied'], ['P-9999', 'beto', 'access_denied'],
    ]);
    const seen = [stdout, stderr, publicDir.body, raw.body, JSON.stringify(publicDir.raw), JSON.stringify(raw.raw)].join('\n');
    for (const forbidden of [TEST_SECRET, signature]) assert.ok(!seen.includes(forbidden), forbidden);
  } finally {
    child.kill();
    await exited;
  }
});

test('CA-P4: with an invalid PORT it exits with code 1 and a fixed message, without listening', () => {
  for (const p of ['abc', '65536', '-1', '']) {
    const r = spawnSync(process.execPath, [MAIN], { env: { ...process.env, PORT: p }, encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 1, p);
    assert.equal(r.stderr.trim(), 'permissions-api: invalid PORT', p);
    assert.equal(r.stdout, '', p);
  }
});

test('CA-P20: listen opens the port only on 127.0.0.1', async () => {
  const s = await launch(fictitiousDeps().deps);
  try {
    assert.equal((s.server.address() as AddressInfo).address, '127.0.0.1');
  } finally { await s.close(); }
});
