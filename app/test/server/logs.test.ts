import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAPS, T_RESP, action, spawnProcess, spawnPermissions, send, newSecret, request, freePort, upload } from './helpers.ts';

// Lo único que puede salir por stderr de app: sus líneas fijas y el aviso de Node sobre lo experimental.
const FIXED_LINE = /^(app: [^@]*|\(node:\d+\) ExperimentalWarning: [^@]*|\(Use `node --trace-warnings \.\.\.` to show where the warning was created\))$/;

test('CA-F32: stdout de app es solo la línea de arranque y stderr solo líneas fijas, sin trampas, valores, IDs ni @', async () => {
  const secret = newSecret();
  const port = await freePort();
  const permissionsPort = await freePort();
  const p = spawnProcess({ PORT: String(port), PERMISSIONS_URL: `http://127.0.0.1:${permissionsPort}`, SERVICES_SECRET: secret });
  await p.line;
  const forbidden = [TRAPS.subject, TRAPS.body, 'Acme', 'integration', 'draft', 'laura.gomez', secret, /P-\d{4}/, /@/];
  // Primero sin la API de permisos: sin su registro de personas app no reconoce a nadie y niega con el 404.
  assert.equal((await request(port, { path: '/api/audit', xUser: 'irene' })).status, 404);
  const permissions = await spawnPermissions(secret, permissionsPort);   // en el puerto que app ya conoce
  try {
    const a = await send(port, 'laura', { channel: 'email', subject: TRAPS.subject, body: `${TRAPS.body}. Necesito un NDA` });
    const id = a.json['requestId'] ?? '';
    await send(port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    await send(port, 'beto', { channel: 'chat', body: `${TRAPS.body} sobre ${id}`, repliesTo: 'm-1' });
    await send(port, 'beto', { channel: 'chat', body: '' });
    await send(port, 'irene', { channel: 'chat', body: TRAPS.body });
    await action(port, 'julia', 'l-0', 'take', id);   // ya no es una acción: 400
    await action(port, 'pablo', 'l-2', 'mark_ready', id);   // no es responsable: 409
    await upload(port, 'carla', 'l-3', id, `bytes ${TRAPS.body}`);
    await upload(port, 'carla', 'l-4', id, '');
    await action(port, 'carla', 'l-5', 'mark_ready', id);
    await action(port, 'carla', 'l-6', 'complete', id);
    for (const [u, path] of [['laura', `/requests/${id}/status`], ['beto', `/requests/${id}/status`], ['beto', '/requests/P-9999'], ['carla', `/requests/${id}`]] as const) {
      assert.notEqual((await request(permissions.port, { path, xUser: u })).status, 500, `${u} ${path}`);
    }
    for (const [u, path] of [['irene', '/api/audit'], ['irene', '/api/metrics'], ['laura', '/api/notifications'], ['carla', '/api/legal/board'], ['beto', '/api/legal/board']] as const) {
      await request(port, { path, xUser: u });
    }
    assert.equal((await request(port, { path: '/api/audit', xUser: 'irene' })).status, 200);
    await request(port, { method: 'POST', path: '/api/simulator/messages', xUser: 'laura', body: 'esto no es un objeto' });
    await request(port, { method: 'POST', path: '/api/simulator/demo', xUser: 'irene', body: {} });
    await request(port, { path: `/internal/requests/${id}/summary` });
    // Se cae permisos: app sigue reconociendo a irene por su última copia del registro, y auditoría da 500 con la línea fija.
    await permissions.finish();
    assert.equal((await request(port, { path: '/api/audit', xUser: 'irene' })).status, 500);
  } finally {
    await permissions.finish();
    const output = await p.finish();
    assert.equal(output.stdout, `app listening on http://127.0.0.1:${port}\n`);
    const lines = output.stderr.split('\n').filter((l) => l !== '');
    assert.ok(lines.includes('app: unexpected error'), 'el 500 sin permisos deja su línea fija');
    for (const line of lines) assert.match(line, FIXED_LINE, line);
    for (const text of [output.stdout, output.stderr]) {
      for (const x of forbidden) {
        if (typeof x === 'string') assert.ok(!text.includes(x), x);
        else assert.doesNotMatch(text, x);
      }
    }
  }
});
