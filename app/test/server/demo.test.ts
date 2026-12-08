import test from 'node:test';
import assert from 'node:assert/strict';
import { assigned, inBoard, json, launch, request, board } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const list = async (port: number, xUser = 'irene'): ReturnType<typeof request> => request(port, { path: '/api/simulator/demo', xUser });
const load = (port: number, body: unknown, xUser = 'irene'): ReturnType<typeof request> =>
  request(port, { method: 'POST', path: '/api/simulator/demo', xUser, body });

test('CA-F9: the list has 20 files with channel, in order, with no subjects or bodies', async () => {
  const s = await launch();
  try {
    const r = await list(s.port);
    assert.equal(r.status, 200);
    const files = JSON.parse(r.text) as { file: string; channel: string; testCase: string }[];
    assert.equal(files.length, 20);
    for (const a of files) assert.deepEqual(Object.keys(a).sort(), ['channel', 'file', 'testCase']);
    // Each file says which case it tests; never its subject or its text.
    assert.equal(new Set(files.map((a) => a.testCase)).size, 20);
    assert.deepEqual(files[0], { file: 'email/m01.eml', channel: 'email', testCase: 'Complete NDA (Laura)' });
    assert.equal(files[11]?.file, 'email/m12.eml');
    assert.deepEqual([files[12]?.file, files[12]?.channel], ['chat/c01.json', 'chat']);
    assert.equal(files[19]?.file, 'chat/c08.json');
    assert.doesNotMatch(r.text, /@|subject|body|Acme|Beta|Gamma|Delta|Omega/);
  } finally { await s.close(); }
});

test('CA-F9: without a valid identity, the list and the load give the single 404', async () => {
  const s = await launch();
  try {
    const without = await request(s.port, { path: '/api/simulator/demo' });
    assert.equal(without.status, 404);
    assert.equal(without.text, NOT_FOUND);
    const post = await request(s.port, { method: 'POST', path: '/api/simulator/demo', body: {} });
    assert.equal(post.status, 404);
    assert.equal(post.text, NOT_FOUND);
  } finally { await s.close(); }
});

test('CA-F9: a file is processed with its original sender and loading it again gives repeated 1', async () => {
  const s = await launch();
  try {
    const a = await load(s.port, { file: 'email/m01.eml' });
    assert.equal(a.status, 200);
    assert.deepEqual(json(a), { processed: 1, repeated: 0, errors: 0 });
    // Irene sends it, but it is recorded under its original sender.
    assert.equal((await request(s.port, { path: '/api/simulator/sent', xUser: 'irene' })).text, '[]');
    let owners = 0;
    for (const u of ['laura', 'ana', 'sofia', 'martin', 'diego']) {
      const e = JSON.parse((await request(s.port, { path: '/api/simulator/sent', xUser: u })).text) as { message: string; channel: string }[];
      owners += e.length;
      if (e.length > 0) assert.deepEqual(e.map((x) => [x.message, x.channel]), [['m-1', 'email']]);
    }
    assert.equal(owners, 1);
    const b = await load(s.port, { file: 'email/m01.eml' });
    assert.deepEqual(json(b), { processed: 0, repeated: 1, errors: 0 });
    assert.equal(await inBoard(s.port), 1);
  } finally { await s.close(); }
});

test('CA-F9: the file with an unknown author counts as a read error', async () => {
  const s = await launch();
  try {
    assert.deepEqual(json(await load(s.port, { file: 'chat/c08.json' })), { processed: 0, repeated: 0, errors: 1 });
  } finally { await s.close(); }
});

test('CA-F9: files outside the list give the single 404 and process nothing', async () => {
  const s = await launch();
  try {
    for (const file of ['../directory.json', '/etc/passwd', 'email/x.eml', 'email/../directory.json', 'directory.json', 'email/m01.eml/', 'EMAIL/m01.eml', '']) {
      const r = await load(s.port, { file });
      assert.equal(r.status, 404, file);
      assert.equal(r.text, NOT_FOUND);
    }
    assert.equal(await inBoard(s.port), 0);
  } finally { await s.close(); }
});

test('CA-F9: a file that is not text or a malformed body gives 400 invalid_json', async () => {
  const s = await launch();
  try {
    for (const body of [{ file: 5 }, [], 'x']) {
      const r = await load(s.port, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.deepEqual(json(r), { kind: 'error', error: 'invalid_json' });
    }
  } finally { await s.close(); }
});

test('CA-F10: loading everything gives 19 processed and 1 error, 11 requests and 9 assigned by dispatch; the second load gives 19 repeated', async () => {
  const s = await launch();
  try {
    const a = await load(s.port, {});
    assert.equal(a.status, 200);
    assert.deepEqual(json(a), { processed: 19, repeated: 0, errors: 1 });
    const t = await board(s.port, 'carla');
    const byPerson = await assigned(s.port);
    // Template has 5 and two people: dispatch splits them 3 and 2. Drafting and specialized review have one each.
    assert.deepEqual(Object.fromEntries(Object.entries(byPerson).map(([k, v]) => [k, v.length])), { carla: 3, pablo: 2, julia: 2, tomas: 2 });
    assert.equal(t.incomplete.length, 2);
    const ids = [...t.incomplete.map((f) => f.id), ...Object.values(byPerson).flat()].sort();
    assert.equal(ids.length, 11);
    assert.deepEqual(ids, Array.from({ length: 11 }, (_, i) => `P-${String(i + 1).padStart(4, '0')}`));

    const b = await load(s.port, {});
    assert.deepEqual(json(b), { processed: 0, repeated: 19, errors: 1 });
    assert.deepEqual(await board(s.port, 'carla'), t);
    assert.deepEqual(await assigned(s.port), byPerson);
  } finally { await s.close(); }
});

test('CA-F10: loaded requests belong to their sender: Laura sees them in «my requests» and Beto does not', async () => {
  const s = await launch();
  try {
    await load(s.port, {});
    const laura = JSON.parse((await request(s.port, { path: '/api/my-requests', xUser: 'laura' })).text) as string[];
    assert.equal(laura.length, 3);
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'beto' })).text, '[]');
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'irene' })).text, '[]');
  } finally { await s.close(); }
});
