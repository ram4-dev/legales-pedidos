import test from 'node:test';
import assert from 'node:assert/strict';
import { SIGNATURE_HEADER, ACCESS_PATH, FIELDS_PATH, EVENTS_PATH, VISIBLE_PATH, signWithBody, signRequest } from '../../src/contract/index.ts';
import { T_INC, T_RESP, launch, send, request } from './helpers.ts';
import type { Request } from './helpers.ts';

const SECRET = 'secret-internal-5e1c';
const NOT_FOUND = '{"error":"not found"}';

// app no atiende nada interno: le pregunta a la API de permisos, que nunca le pide datos a app.
test('app no atiende /interno/*: las viejas rutas de ficha y detalle y las de permisos dan el 404 único, firmadas o no', async () => {
  const s = await launch();
  try {
    const a = await send(s.port, 'laura', { channel: 'chat', body: T_INC });
    await send(s.port, 'laura', { channel: 'chat', body: T_RESP, repliesTo: a.json['message'] });
    const id = a.json['requestId'] ?? '';
    const body = { user: 'carla', requestId: id, summary: null };
    const bytes = new TextEncoder().encode(JSON.stringify(body));
    const cases: [string, Request][] = [];
    for (const path of [`/internal/requests/${id}/summary`, `/internal/requests/${id}/detail`, EVENTS_PATH]) {
      cases.push([`${path} sin firma`, { path, xUser: 'carla' }]);
      cases.push([`${path} firmada`, { path, headers: { [SIGNATURE_HEADER]: await signRequest(SECRET, 'GET', path) } }]);
    }
    for (const path of [VISIBLE_PATH, ACCESS_PATH, FIELDS_PATH]) {
      cases.push([`${path} sin firma`, { method: 'POST', path, body }]);
      cases.push([`${path} firmada`, { method: 'POST', path, body, headers: { [SIGNATURE_HEADER]: await signWithBody(SECRET, 'POST', path, bytes) } }]);
    }
    for (const [name, p] of cases) {
      const r = await request(s.port, p);
      assert.equal(r.status, 404, name);
      assert.equal(r.text, NOT_FOUND, name);
    }
  } finally { await s.close(); }
});
