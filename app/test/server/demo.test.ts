import test from 'node:test';
import assert from 'node:assert/strict';
import { assigned, inBoard, json, launch, request, board } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const list = async (port: number, xUser = 'irene'): ReturnType<typeof request> => request(port, { path: '/api/simulator/demo', xUser });
const load = (port: number, body: unknown, xUser = 'irene'): ReturnType<typeof request> =>
  request(port, { method: 'POST', path: '/api/simulator/demo', xUser, body });

test('CA-F9: la lista tiene 20 archivos con canal, en orden, sin asuntos ni cuerpos', async () => {
  const s = await launch();
  try {
    const r = await list(s.port);
    assert.equal(r.status, 200);
    const files = JSON.parse(r.text) as { file: string; channel: string; testCase: string }[];
    assert.equal(files.length, 20);
    for (const a of files) assert.deepEqual(Object.keys(a).sort(), ['channel', 'file', 'testCase']);
    // Cada archivo dice qué caso prueba; nunca su asunto ni su texto.
    assert.equal(new Set(files.map((a) => a.testCase)).size, 20);
    assert.deepEqual(files[0], { file: 'email/m01.eml', channel: 'email', testCase: 'NDA completo (Laura)' });
    assert.equal(files[11]?.file, 'email/m12.eml');
    assert.deepEqual([files[12]?.file, files[12]?.channel], ['chat/c01.json', 'chat']);
    assert.equal(files[19]?.file, 'chat/c08.json');
    assert.doesNotMatch(r.text, /@|asunto|cuerpo|Acme|Beta|Gamma|Delta|Omega/);
  } finally { await s.close(); }
});

test('CA-F9: sin identidad válida, la lista y la carga dan el 404 único', async () => {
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

test('CA-F9: un archivo se procesa con su remitente original y repetido da repetidos 1', async () => {
  const s = await launch();
  try {
    const a = await load(s.port, { file: 'email/m01.eml' });
    assert.equal(a.status, 200);
    assert.deepEqual(json(a), { processed: 1, repeated: 0, errors: 0 });
    // Lo manda Irene, pero queda a nombre de su remitente original.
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

test('CA-F9: el archivo con autor desconocido cuenta como error de lectura', async () => {
  const s = await launch();
  try {
    assert.deepEqual(json(await load(s.port, { file: 'chat/c08.json' })), { processed: 0, repeated: 0, errors: 1 });
  } finally { await s.close(); }
});

test('CA-F9: archivos fuera de la lista dan el 404 único y no procesan nada', async () => {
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

test('CA-F9: un archivo que no es texto o un cuerpo mal formado da 400 json_invalido', async () => {
  const s = await launch();
  try {
    for (const body of [{ file: 5 }, [], 'x']) {
      const r = await load(s.port, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.deepEqual(json(r), { kind: 'error', error: 'invalid_json' });
    }
  } finally { await s.close(); }
});

test('CA-F10: cargar todo da 19 procesados y 1 error, 11 pedidos y 9 asignados por el despacho; la segunda carga da 19 repetidos', async () => {
  const s = await launch();
  try {
    const a = await load(s.port, {});
    assert.equal(a.status, 200);
    assert.deepEqual(json(a), { processed: 19, repeated: 0, errors: 1 });
    const t = await board(s.port, 'carla');
    const byPerson = await assigned(s.port);
    // Plantilla tiene 5 y dos personas: el despacho reparte 3 y 2. Redacción y revisión especializada tienen una cada una.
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

test('CA-F10: los pedidos cargados son de su remitente: Laura los ve en «mis pedidos» y Beto no', async () => {
  const s = await launch();
  try {
    await load(s.port, {});
    const laura = JSON.parse((await request(s.port, { path: '/api/my-requests', xUser: 'laura' })).text) as string[];
    assert.equal(laura.length, 3);
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'beto' })).text, '[]');
    assert.equal((await request(s.port, { path: '/api/my-requests', xUser: 'irene' })).text, '[]');
  } finally { await s.close(); }
});
