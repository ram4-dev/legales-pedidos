import test from 'node:test';
import assert from 'node:assert/strict';
import { USERS } from '../fake-permissions.ts';
import { launch, request } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';

test('CA-F4: GET /api/usuarios lista las 11 identidades con claves exactas y sin email', async () => {
  const s = await launch();
  try {
    const r = await request(s.port, { path: '/api/users' });
    assert.equal(r.status, 200);
    assert.match(String(r.headers['content-type']), /^application\/json; charset=utf-8$/);
    assert.equal(r.headers['cache-control'], 'no-store');
    const list = JSON.parse(r.text) as Record<string, unknown>[];
    assert.equal(list.length, 11);
    assert.deepEqual(list.map((u) => u['id']), USERS.map((u) => u.id));
    for (const u of list) {
      const expected = u['role'] === 'legal' ? ['id', 'name', 'role', 'task'] : ['id', 'name', 'role'];
      assert.deepEqual(Object.keys(u).sort(), expected.sort(), String(u['id']));
    }
    assert.doesNotMatch(r.text, /@|email/);
    assert.deepEqual(list.find((u) => u['id'] === 'carla'), { id: 'carla', name: 'Carla Ríos', role: 'legal', task: 'template' });
    assert.equal(list.find((u) => u['id'] === 'irene')?.['role'], 'admin');
  } finally { await s.close(); }
});

test('CA-F4: una ruta /api/* con X-User ausente, repetido, en mayúsculas o desconocido da el mismo 404 único', async () => {
  const s = await launch();
  try {
    const paths = ['/api/my-requests', '/api/legal/board', '/api/audit', '/api/nonexistent'];
    const cases: (string | readonly string[] | undefined)[] = [undefined, ['laura', 'laura'], 'Ana', 'ANA', 'unknown', ''];
    for (const path of paths) {
      for (const xUser of cases) {
        const r = await request(s.port, xUser === undefined ? { path } : { path, xUser });
        assert.equal(r.status, 404, `${path} ${JSON.stringify(xUser)}`);
        assert.equal(r.text, NOT_FOUND);
        assert.equal(r.headers['content-type'], 'application/json; charset=utf-8');
      }
    }
  } finally { await s.close(); }
});

test('CA-F4: otro método u otra ruta dan el 404 único, incluso con identidad válida', async () => {
  const s = await launch();
  try {
    for (const p of [
      { method: 'POST', path: '/api/users' },
      { method: 'DELETE', path: '/api/users' },
      { path: '/api/users/x' },
      { path: '/other' },
      { path: '/api/thing', xUser: 'laura' },
      { method: 'POST', path: '/', body: {} },
    ]) {
      const r = await request(s.port, p);
      assert.equal(r.status, 404, JSON.stringify(p));
      assert.equal(r.text, NOT_FOUND);
    }
  } finally { await s.close(); }
});

test('app no sirve la interfaz ni la API de permisos: /, /assets y /pedidos/* dan el 404 único', async () => {
  const s = await launch();
  try {
    for (const path of ['/', '/assets/index.js', '/requests/P-0001/status', '/requests/P-0001', '/index.html']) {
      const r = await request(s.port, { path, xUser: 'laura' });
      assert.equal(r.status, 404, path);
      assert.equal(r.text, NOT_FOUND, path);
    }
  } finally { await s.close(); }
});
