import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  ACCESSES, DECIDER_NOTICE, SIGNATURE_HEADER, SUMMARIES, ACCESS_RESULTS, ACCESS_PATH, FIELDS_PATH, VISIBLE_PATH, QUERY_CAP, accessQuery, fieldQuery, visibleQuery,
  httpDecider, signWithBody, signRequest, permissionsEventRead, callInternal, accessResponse, fieldResponse, visibleResponse, verifySignature,
  verifySignatureWithBody,
} from '../../src/contract/index.ts';
import type {
  Access, AccessQuery, VisibleQuery, VisibleDecision, PermissionsDecider, RequestSummary, AccessResponse, VisibleResponse, AccessResult,
  SignatureVerification,
} from '../../src/contract/index.ts';

const SECRET = 'secret-e2e-4b9d';
const T0 = 1765100000;
const PATH_V = '/internal/permissions/visible';
const PATH_A = '/internal/permissions/access';
const toBytes = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const BODY_0 = toBytes({ user: 'carla', summaries: [{ id: 'P-0004' }] });
const reference = (secret: string, path: string, t: number, body: Uint8Array, method = 'POST'): string =>
  `t=${t},f=${createHmac('sha256', secret).update(`v2\n${method}\n${path}\n${t}\n${createHash('sha256').update(body).digest('hex')}`).digest('hex')}`;

const AT = '2026-12-01T09:00:00.000Z';
const LISTING = { id: 'permissions:1', source: 'permissions', at: AT, user: 'carla', action: 'listing', count: 3 };
const ACCESS = { id: 'permissions:2', source: 'permissions', at: AT, requestId: 'P-0004', user: null, action: 'access_denied' };
const read = (...events: readonly unknown[]): unknown => ({ kind: 'ok', events, cursor: 'permissions:2' });

test('CA-U10: lecturaHechosPermisos acepta listado con seis claves exactas y rechaza listado con pedidoId, sin cantidad o con cantidad inválida, y acceso con cantidad', () => {
  const ok = read(LISTING, ACCESS, { ...LISTING, id: 'permissions:3', user: null, count: 0 });
  assert.deepEqual(permissionsEventRead(ok), ok);
  const rejected: readonly (readonly [string, unknown])[] = [
    ['listado con pedidoId', { ...LISTING, requestId: 'P-0004' }],
    ['listado sin cantidad y con pedidoId', { id: LISTING.id, source: 'permissions', at: AT, user: 'carla', action: 'listing', requestId: 'P-0004' }],
    ['listado sin cantidad', { id: LISTING.id, source: 'permissions', at: AT, user: 'carla', action: 'listing' }],
    ['cantidad negativa', { ...LISTING, count: -1 }],
    ['cantidad decimal', { ...LISTING, count: 1.5 }],
    ['cantidad de texto', { ...LISTING, count: '3' }],
    ['cantidad no segura', { ...LISTING, count: Number.MAX_SAFE_INTEGER + 1 }],
    ['séptima clave', { ...LISTING, body: 'TRAP' }],
    ['acceso con cantidad', { ...ACCESS, count: 1 }],
    ['acceso con cantidad en lugar de pedidoId', { id: ACCESS.id, source: 'permissions', at: AT, user: null, action: 'access_denied', count: 1 }],
    ['acceso sin pedidoId', { id: ACCESS.id, source: 'permissions', at: AT, user: null, action: 'access_denied', extra: 1 }],
    ['listado con usuario numérico', { ...LISTING, user: 4 }],
  ];
  for (const [d, h] of rejected) assert.equal(permissionsEventRead(read(LISTING, h)), undefined, d);
});

test('CA-U7: firmarConCuerpo da t=<t>,f=<hex> igual a createHmac sobre v2, método, ruta, t y el SHA-256 del cuerpo, y rechaza con secreto vacío', async () => {
  assert.equal(await signWithBody(SECRET, 'POST', PATH_V, BODY_0, T0), reference(SECRET, PATH_V, T0, BODY_0));
  assert.equal(await signWithBody(SECRET, 'POST', PATH_A, new Uint8Array(0), T0), reference(SECRET, PATH_A, T0, new Uint8Array(0)));
  const now = Math.floor(Date.now() / 1000);
  const f = await signWithBody(SECRET, 'POST', PATH_V, BODY_0);
  assert.ok([now - 1, now, now + 1].some((t) => f === reference(SECRET, PATH_V, t, BODY_0)));
  await assert.rejects(signWithBody('', 'POST', PATH_V, BODY_0, T0));
});

test('CA-U7: verificarFirmaConCuerpo acepta solo el mismo método, ruta, cuerpo y secreto dentro de ±60 s y da invalida sin rechazar en cualquier otro caso', async () => {
  const F = reference(SECRET, PATH_V, T0, BODY_0);
  const f = F.split('f=')[1] ?? '';
  const altered = Uint8Array.from(BODY_0);
  altered[3] = (altered[3] ?? 0) ^ 1;
  const otherRequest = toBytes({ user: 'carla', summaries: [{ id: 'P-0005' }] });
  const v1 = await signRequest(SECRET, 'POST', PATH_V, T0);
  const table: readonly (readonly [string, unknown, string, string, Uint8Array, number, string, SignatureVerification])[] = [
    ['válida en t', F, 'POST', PATH_V, BODY_0, T0, SECRET, 'valid'],
    ['válida en t + 60', F, 'POST', PATH_V, BODY_0, T0 + 60, SECRET, 'valid'],
    ['válida en t - 60', F, 'POST', PATH_V, BODY_0, T0 - 60, SECRET, 'valid'],
    ['cuerpo alterado en un byte', F, 'POST', PATH_V, altered, T0, SECRET, 'invalid'],
    ['cuerpo de otra consulta', F, 'POST', PATH_V, otherRequest, T0, SECRET, 'invalid'],
    ['cuerpo vacío', F, 'POST', PATH_V, new Uint8Array(0), T0, SECRET, 'invalid'],
    ['método GET', F, 'GET', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['método PUT', F, 'PUT', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['la otra ruta', F, 'POST', PATH_A, BODY_0, T0, SECRET, 'invalid'],
    ['ruta con query', F, 'POST', `${PATH_V}?x=1`, BODY_0, T0, SECRET, 'invalid'],
    ['ruta con barra final', F, 'POST', `${PATH_V}/`, BODY_0, T0, SECRET, 'invalid'],
    ['ahora = t + 61', F, 'POST', PATH_V, BODY_0, T0 + 61, SECRET, 'invalid'],
    ['ahora = t - 61', F, 'POST', PATH_V, BODY_0, T0 - 61, SECRET, 'invalid'],
    ['otro secreto', F, 'POST', PATH_V, BODY_0, T0, 'other-secret', 'invalid'],
    ['secreto vacío', F, 'POST', PATH_V, BODY_0, T0, '', 'invalid'],
    ['undefined', undefined, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['list', [F], 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['empty', '', 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['espacio después', `${F} `, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['f en mayúsculas', `t=${T0},f=${f.toUpperCase()}`, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['f de 63', `t=${T0},f=${f.slice(0, -1)}`, 'POST', PATH_V, BODY_0, T0, SECRET, 'invalid'],
    ['t cambiado con el mismo f', `t=${T0 + 1},f=${f}`, 'POST', PATH_V, BODY_0, T0 + 1, SECRET, 'invalid'],
    ['firma v1 de la misma ruta y método', v1, 'POST', PATH_V, BODY_0, Number(v1.split(',')[0]?.slice(2)), SECRET, 'invalid'],
  ];
  for (const [d, value, method, path, body, now, secret, expected] of table) {
    assert.equal(await verifySignatureWithBody(value, secret, method, path, body, now), expected, d);
  }
});

test('CA-U7: una firma v1 no vale como v2 ni una v2 como v1, y verificarFirmaConCuerpo usa crypto.subtle.verify', async () => {
  const v1 = await signRequest(SECRET, 'POST', PATH_V, T0);
  const v2 = await signWithBody(SECRET, 'POST', PATH_V, BODY_0, T0);
  assert.equal(await verifySignature(v1, SECRET, 'POST', PATH_V, T0), 'valid');
  assert.equal(await verifySignature(v2, SECRET, 'POST', PATH_V, T0), 'invalid');
  assert.equal(await verifySignatureWithBody(v2, SECRET, 'POST', PATH_V, BODY_0, T0), 'valid');
  assert.equal(await verifySignatureWithBody(v1, SECRET, 'POST', PATH_V, BODY_0, T0), 'invalid');
  const source = readFileSync(new URL('../../../contract/src/services.ts', import.meta.url), 'utf8');
  const i = source.indexOf('export async function verifySignatureWithBody');
  assert.notEqual(i, -1);
  const body = source.slice(i, source.indexOf('\n}\n', i));
  assert.ok(body.includes('crypto.subtle.verify('));
  for (const forbidden of ['crypto.subtle.sign(', 'hex(', '.includes(', 'timingSafeEqual']) assert.ok(!body.includes(forbidden), forbidden);
});

type Handler = (req: IncomingMessage, res: ServerResponse, body: Buffer) => void;
interface Received {
  readonly method: string; readonly url: string; readonly type: string | undefined; readonly body: Buffer;
  readonly verification: SignatureVerification; readonly raw: readonly string[];
}
async function withServer(m: Handler, f: (url: string, received: Received[]) => Promise<void>): Promise<void> {
  const received: Received[] = [];
  const s: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const signature = req.headers[SIGNATURE_HEADER];
      void verifySignatureWithBody(signature, SECRET, req.method ?? '', req.url ?? '', body).then((verification) => {
        received.push({ method: req.method ?? '', url: req.url ?? '', type: req.headers['content-type'], body, verification, raw: req.rawHeaders });
        m(req, res, body);
      });
    });
  });
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  try { await f(url, received); } finally { await new Promise<void>((r) => { s.close(() => { r(); }); s.closeAllConnections(); }); }
}
const reply = (status: number, body: string): Handler => (_q, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body); };

test('CA-U8: llamarInterno con cuerpo hace POST JSON firmado v2 sobre los bytes que recibe un node:http real, también con ñ y é, y clasifica las fallas como el GET', async () => {
  const query = { user: 'carla', note: 'ñandú café él', summaries: [{ id: 'P-0004' }] };
  await withServer(reply(200, '{"kind":"ok"}'), async (url, received) => {
    assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_V, query), { kind: 'ok', body: { kind: 'ok' } });
    assert.equal(received.length, 1);
    const r = received[0];
    assert.equal(r?.method, 'POST');
    assert.equal(r?.url, PATH_V);
    assert.equal(r?.type, 'application/json');
    assert.equal(r?.verification, 'valid');
    assert.deepEqual(r?.body, Buffer.from(JSON.stringify(query), 'utf8'));
    assert.ok(r?.body.includes(Buffer.from('ñ', 'utf8')));
    const seen = `${r?.raw.join('\n')}\n${r?.url}`.toLowerCase();
    assert.ok(!seen.includes(SECRET));
    assert.equal(r?.raw.filter((h) => h.toLowerCase() === SIGNATURE_HEADER).length, 1);
  });
  // una consulta puntual con cuerpo falsy sigue siendo con cuerpo
  await withServer(reply(200, '{}'), async (url, received) => {
    assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_A, null), { kind: 'ok', body: {} });
    assert.equal(received[0]?.method, 'POST');
    assert.equal(received[0]?.body.toString('utf8'), 'null');
    assert.equal(received[0]?.verification, 'valid');
  });
  const closed = await new Promise<string>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; s.close(() => { res(u); }); });
  });
  assert.deepEqual(await callInternal({ url: closed, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'no_response' });
  const slow: readonly (readonly [string, Handler])[] = [
    ['silence', () => { /* nunca contesta */ }],
    ['cuerpo colgado', (_q, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); }],
  ];
  for (const [d, m] of slow) {
    await withServer(m, async (url) => {
      assert.deepEqual(await callInternal({ url, secret: SECRET, timeMs: 200 }, PATH_V, query), { kind: 'failure', failure: 'timed_out' }, d);
    });
  }
  for (const status of [404, 500]) {
    await withServer(reply(status, '{}'), async (url) => {
      assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'rejected' }, String(status));
    });
  }
  await withServer(reply(200, 'no es json'), async (url) => {
    assert.deepEqual(await callInternal({ url, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'outside_contract' });
  });
  await withServer(reply(200, '{}'), async (url, received) => {
    assert.deepEqual(await callInternal({ url, secret: '' }, PATH_V, query), { kind: 'failure', failure: 'rejected' });
    assert.deepEqual(received, []);
  });
  await withServer(reply(200, '{}'), async (destination, inDestination) => {
    await withServer((_q, res) => { res.writeHead(307, { location: `${destination}/stolen` }); res.end(); }, async (source, inSource) => {
      assert.deepEqual(await callInternal({ url: source, secret: SECRET }, PATH_V, query), { kind: 'failure', failure: 'no_response' });
      assert.equal(inSource.length, 1);
      assert.deepEqual(inDestination, []);
    });
  });
});

test('CA-U4: el contrato exporta las rutas internas nuevas, el tope, el aviso del decisor, ACCESOS y RESULTADOS_ACCESO', () => {
  assert.equal(VISIBLE_PATH, '/internal/permissions/visible');
  assert.equal(ACCESS_PATH, '/internal/permissions/access');
  assert.equal(FIELDS_PATH, '/internal/permissions/fields');
  assert.equal(QUERY_CAP, 1048576);
  assert.equal(DECIDER_NOTICE, 'app: permissions did not decide, denying');
  assert.deepEqual(ACCESSES, ['attachment', 'delivery']);
  assert.deepEqual(ACCESS_RESULTS, ['allowed', 'denied']);
});

test('CA-U4: consultas, respuestas y DecisorPermisos son uniones de tipos sin boolean (typecheck)', async () => {
  const f: RequestSummary = SUMMARIES.in_template;
  const cv: VisibleQuery = { user: null, summaries: [f] };
  const ca: AccessQuery = { access: 'delivery', user: 'ana', summary: f };
  const rv: VisibleResponse = { kind: 'ok', visible: [{ id: 'P-0004', role: 'requester', fields: ['status'] } satisfies VisibleDecision] };
  const ra: AccessResponse = { kind: 'allowed' };
  const a: Access = 'attachment';
  const r: AccessResult = 'denied';
  // @ts-expect-error 'otro' no es un Acceso
  const bad: Access = 'other';
  // @ts-expect-error 'quizas' no es una clase de RespuestaAcceso
  const bad2: AccessResponse = { kind: 'maybe' };
  const decider: PermissionsDecider = { visible: async () => [], access: async () => 'denied', fields: async () => [] };
  assert.deepEqual([cv.summaries.length, ca.access, rv.kind, ra.kind, a, r, bad, bad2.kind], [1, 'delivery', 'ok', 'allowed', 'attachment', 'denied', 'other', 'maybe']);
  assert.deepEqual(await decider.visible(null, []), []);
  const source = [readFileSync(new URL('../../../contract/src/services.ts', import.meta.url), 'utf8'), readFileSync(new URL('../../src/contract/permissions-client.ts', import.meta.url), 'utf8')].join('\n');
  assert.ok(!/\bboolean\b|\bany\b/.test(source));
});

const QUERY_V = { user: 'carla', summaries: [SUMMARIES.in_template, SUMMARIES.in_drafting] };
const QUERY_A = { access: 'attachment', user: 'carla', summary: SUMMARIES.in_template };

test('CA-U5: consultaVisibles y consultaAcceso copian la consulta válida sin claves extra y dan undefined ante cualquier pieza inválida o un id repetido', () => {
  const trap = 'content-trap-7c2e';
  const withExtra = {
    user: 'carla', extra: trap,
    summaries: [{ ...SUMMARIES.in_template, content: trap }, { ...SUMMARIES.in_drafting, attachments: [trap] }],
  };
  const v = visibleQuery(withExtra);
  assert.deepEqual(v, QUERY_V);
  assert.ok(!JSON.stringify(v).includes(trap));
  assert.notEqual(v?.summaries[0], SUMMARIES.in_template);
  assert.deepEqual(visibleQuery({ user: null, summaries: [] }), { user: null, summaries: [] });
  const a = accessQuery({ ...QUERY_A, extra: trap, summary: { ...SUMMARIES.in_template, content: trap } });
  assert.deepEqual(a, QUERY_A);
  assert.ok(!JSON.stringify(a).includes(trap));
  assert.deepEqual(accessQuery({ ...QUERY_A, access: 'delivery', user: null }), { ...QUERY_A, access: 'delivery', user: null });

  const f = SUMMARIES.in_template;
  const batch = (c: Record<string, unknown>): unknown => ({ ...QUERY_V, ...c });
  const badV: readonly (readonly [string, unknown])[] = [
    ['no es objeto', 'text'], ['null', null], ['list', []], ['sin usuario', { summaries: [] }], ['usuario numérico', batch({ user: 4 })],
    ['usuario undefined', batch({ user: undefined })], ['sin fichas', { user: null }], ['fichas no es lista', batch({ summaries: {} })],
    ['ficha no es objeto', batch({ summaries: [3] })], ['ficha sin id', batch({ summaries: [{ ...f, id: undefined }] })], ['id numérico', batch({ summaries: [{ ...f, id: 4 }] })],
    ['estado desconocido', batch({ summaries: [{ ...f, status: 'invented' }] })], ['responsable numérico', batch({ summaries: [{ ...f, assignee: 4 }] })],
    ['falta con campo desconocido', batch({ summaries: [{ ...f, missing: ['zzz'] }] })], ['solicitantes con número', batch({ summaries: [{ ...f, requesters: [4] }] })],
    ['id repetido', batch({ summaries: [f, { ...SUMMARIES.in_drafting, id: f.id }] })], ['la misma ficha dos veces', batch({ summaries: [f, f] })],
    ['id vacío', batch({ summaries: [{ ...f, id: '' }] })], ['id fuera de formato', batch({ summaries: [{ ...f, id: 'request-4' }] })],
    ['id con tres dígitos', batch({ summaries: [{ ...f, id: 'P-004' }] })], ['id en minúsculas', batch({ summaries: [{ ...f, id: 'p-0004' }] })],
  ];
  for (const [d, e] of badV) assert.equal(visibleQuery(e), undefined, d);
  const single = (c: Record<string, unknown>): unknown => ({ ...QUERY_A, ...c });
  const badA: readonly (readonly [string, unknown])[] = [
    ['no es objeto', 3], ['sin acceso', { user: null, summary: f }], ['acceso desconocido', single({ access: 'remove' })], ['acceso numérico', single({ access: 1 })],
    ['usuario numérico', single({ user: 4 })], ['sin usuario', { access: 'attachment', summary: f }], ['sin ficha', { access: 'attachment', user: null }],
    ['ficha inválida', single({ summary: { ...f, status: 'x' } })], ['ficha sin id', single({ summary: { ...f, id: undefined } })], ['ficha es lista', single({ summary: [f] })],
    ['ficha con id vacío', single({ summary: { ...f, id: '' } })], ['ficha con id fuera de formato', single({ summary: { ...f, id: 'P-1' } })],
  ];
  for (const [d, e] of badA) assert.equal(accessQuery(e), undefined, d);
});

test('CA-U6: respuestaVisibles exige claves exactas, ids pedidos sin repetir, rol y campos válidos y no vacíos', () => {
  const requested = [SUMMARIES.in_template, SUMMARIES.in_drafting];
  const D4 = { id: 'P-0004', role: 'legal_assignee', fields: ['status', 'assignee'] };
  const D5 = { id: 'P-0005', role: 'legal_other', fields: ['status'] };
  const ok = visibleResponse({ kind: 'ok', visible: [D4, D5] }, requested);
  assert.deepEqual(ok, { kind: 'ok', visible: [D4, D5] });
  assert.deepEqual(visibleResponse({ kind: 'ok', visible: [] }, requested), { kind: 'ok', visible: [] });
  assert.deepEqual(visibleResponse({ kind: 'ok', visible: [D5] }, requested), { kind: 'ok', visible: [D5] });
  const copied = visibleResponse({ kind: 'ok', visible: [D4] }, requested);
  assert.notEqual(copied?.visible[0], D4);
  const withIt = (...v: unknown[]): unknown => ({ kind: 'ok', visible: v });
  const bad: readonly (readonly [string, unknown])[] = [
    ['no es objeto', null], ['text', 'ok'], ['clase otra', { kind: 'no', visible: [] }], ['sin visibles', { kind: 'ok' }], ['visibles no es lista', { kind: 'ok', visible: {} }],
    ['clave de más', { kind: 'ok', visible: [], extra: 1 }], ['elemento no es objeto', withIt(3)], ['elemento con clave de más', withIt({ ...D4, summary: SUMMARIES.in_template })],
    ['elemento sin campos', withIt({ id: 'P-0004', role: 'legal_other' })], ['id no pedido', withIt({ ...D4, id: 'P-0099' })], ['id numérico', withIt({ ...D4, id: 4 })],
    ['id repetido', withIt(D4, { ...D5, id: 'P-0004' })], ['mismo elemento dos veces', withIt(D4, D4)], ['rol otro_empleado', withIt({ ...D4, role: 'other_employee' })],
    ['rol desconocido', withIt({ ...D4, role: 'admin' })], ['campos vacío', withIt({ ...D4, fields: [] })], ['campos no es lista', withIt({ ...D4, fields: 'status' })],
    ['campo desconocido', withIt({ ...D4, fields: ['status', 'secret'] })], ['campo repetido', withIt({ ...D4, fields: ['status', 'status'] })], ['campo numérico', withIt({ ...D4, fields: [1] })],
  ];
  for (const [d, e] of bad) assert.equal(visibleResponse(e, requested), undefined, d);
});

test('CA-U6: respuestaAcceso acepta solo permitido o denegado, sin claves de más', () => {
  assert.deepEqual(accessResponse({ kind: 'allowed' }), { kind: 'allowed' });
  assert.deepEqual(accessResponse({ kind: 'denied' }), { kind: 'denied' });
  const bad: readonly unknown[] = [
    null, 'allowed', [], {}, { kind: 'ok' }, { kind: 'ALLOWED' }, { kind: 1 }, { kind: 'allowed', extra: 1 }, { kind: 'allowed', visible: [] },
    { kind: ['allowed'] }, { kind: true },
  ];
  for (const m of bad) assert.equal(accessResponse(m), undefined, JSON.stringify(m));
});

test('CA-U9: decisorHttp pregunta por POST y devuelve lo validado; ante cada falla y cada respuesta fuera de contrato niega con AVISO_DECISOR sin URL, secreto ni IDs', async () => {
  const summaries = [SUMMARIES.in_template, SUMMARIES.in_drafting];
  const D4 = { id: 'P-0004', role: 'legal_assignee', fields: ['status', 'assignee', 'missing', 'content', 'attachments'] };
  await withServer(
    (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.url === VISIBLE_PATH ? JSON.stringify({ kind: 'ok', visible: [D4] }) : '{"kind":"allowed"}'); },
    async (url, received) => {
      const notices: string[] = [];
      const d = httpDecider({ url, secret: SECRET }, (l) => notices.push(l));
      assert.deepEqual(await d.visible('carla', summaries), [D4]);
      assert.equal(await d.access('attachment', 'carla', { ...SUMMARIES.in_template, content: 'trap' } as RequestSummary), 'allowed');
      assert.deepEqual(notices, []);
      assert.deepEqual(received.map((r) => [r.method, r.url, r.verification]), [['POST', VISIBLE_PATH, 'valid'], ['POST', ACCESS_PATH, 'valid']]);
      assert.deepEqual(JSON.parse(received[0]?.body.toString('utf8') ?? ''), { user: 'carla', summaries });
      assert.deepEqual(JSON.parse(received[1]?.body.toString('utf8') ?? ''), { access: 'attachment', user: 'carla', summary: SUMMARIES.in_template });
    },
  );
  const closed = await new Promise<string>((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; s.close(() => { res(u); }); });
  });
  const modes: readonly (readonly [string, string | undefined, Handler | undefined])[] = [
    ['puerto cerrado', closed, undefined],
    ['silence', undefined, () => { /* nunca contesta */ }],
    ['404', undefined, reply(404, '{}')],
    ['500', undefined, reply(500, '{}')],
    ['no es JSON', undefined, reply(200, 'no es json')],
    ['respuesta de la otra consulta', undefined, reply(200, '{"kind":"ok","visible":[]}')],
    ['clase ok con clave de más', undefined, reply(200, '{"kind":"ok","visible":[],"x":1}')],
    ['id no pedido', undefined, reply(200, JSON.stringify({ kind: 'ok', visible: [{ ...D4, id: 'P-0099' }] }))],
    ['permitido con clave de más', undefined, reply(200, '{"kind":"allowed","x":1}')],
    ['clase desconocida', undefined, reply(200, '{"kind":"maybe"}')],
  ];
  for (const [name, fixedUrl, m] of modes) {
    const test = async (url: string): Promise<void> => {
      const notices: string[] = [];
      const d = httpDecider({ url, secret: SECRET, timeMs: 200 }, (l) => notices.push(l));
      const v = await d.visible('carla', summaries);
      const a = await d.access('delivery', 'ana', SUMMARIES.completed);
      // la respuesta del modo "otra consulta" es válida para visibles; lo que importa es que acceso niegue
      if (name !== 'respuesta de la otra consulta') assert.deepEqual(v, [], name);
      assert.equal(a, 'denied', name);
      // una línea por consulta negada: dos, salvo si la respuesta de visibles es válida (solo niega acceso)
      assert.deepEqual(notices, name === 'respuesta de la otra consulta' ? [DECIDER_NOTICE] : [DECIDER_NOTICE, DECIDER_NOTICE], name);
      for (const l of notices) for (const forbidden of [url, SECRET, 't=', 'P-0', '@']) assert.ok(!l.includes(forbidden), `${name}: ${forbidden}`);
    };
    if (fixedUrl !== undefined) await test(fixedUrl);
    else await withServer(m ?? (() => undefined), async (url) => { await test(url); });
  }
  const without: PermissionsDecider = httpDecider({ url: closed, secret: SECRET });
  assert.deepEqual(await without.visible(null, []), []);
  assert.equal(await without.access('attachment', null, SUMMARIES.received), 'denied');
  assert.equal(await httpDecider({ url: closed, secret: '' }).access('attachment', 'carla', SUMMARIES.received), 'denied');
});

test('consultaCampos copia usuario, pedidoId y ficha (o null) sin claves extra, y da undefined ante cualquier pieza inválida o una ficha de otro pedido', () => {
  const f = SUMMARIES.in_template;
  assert.deepEqual(fieldQuery({ user: 'carla', requestId: f.id, summary: { ...f, content: 'trap' } }), { user: 'carla', requestId: f.id, summary: f });
  assert.deepEqual(fieldQuery({ user: null, requestId: 'P-9999', summary: null }), { user: null, requestId: 'P-9999', summary: null });
  const bad: readonly unknown[] = [
    null, [], 'x', {}, { user: 'carla', requestId: f.id }, { user: 'carla', requestId: f.id, summary: null, extra: 1 },
    { user: 3, requestId: f.id, summary: null }, { user: 'carla', requestId: 'P-1', summary: null }, { user: 'carla', requestId: 'p-0004', summary: null },
    { user: 'carla', requestId: 'P-0099', summary: f }, { user: 'carla', requestId: f.id, summary: { ...f, status: 'invented' } },
    { user: 'carla', requestId: f.id, summary: 3 },
  ];
  for (const m of bad) assert.equal(fieldQuery(m), undefined, JSON.stringify(m));
});

test('respuestaCampos acepta campos válidos sin repetir, también vacíos, y nada más', () => {
  assert.deepEqual(fieldResponse({ kind: 'ok', fields: ['status', 'missing'] }), { kind: 'ok', fields: ['status', 'missing'] });
  assert.deepEqual(fieldResponse({ kind: 'ok', fields: [] }), { kind: 'ok', fields: [] });
  const bad: readonly unknown[] = [
    null, {}, { kind: 'ok' }, { kind: 'allowed' }, { kind: 'ok', fields: ['status'], x: 1 }, { kind: 'ok', fields: ['invented'] },
    { kind: 'ok', fields: ['status', 'status'] }, { kind: 'ok', fields: 'status' },
  ];
  for (const m of bad) assert.equal(fieldResponse(m), undefined, JSON.stringify(m));
});

test('decisorHttp.campos pregunta por POST firmado con la ficha clave por clave (o null) y niega con [] y AVISO_DECISOR ante falla o respuesta fuera de contrato', async () => {
  await withServer(
    (_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"kind":"ok","fields":["status","assignee","missing"]}'); },
    async (url, received) => {
      const notices: string[] = [];
      const d = httpDecider({ url, secret: SECRET }, (l) => notices.push(l));
      assert.deepEqual(await d.fields('laura', 'P-0004', { ...SUMMARIES.in_template, content: 'trap' } as RequestSummary), ['status', 'assignee', 'missing']);
      assert.deepEqual(await d.fields(null, 'P-9999', undefined), ['status', 'assignee', 'missing']);
      assert.deepEqual(notices, []);
      assert.deepEqual(received.map((r) => [r.method, r.url, r.verification]), [['POST', FIELDS_PATH, 'valid'], ['POST', FIELDS_PATH, 'valid']]);
      assert.deepEqual(JSON.parse(received[0]?.body.toString('utf8') ?? ''), { user: 'laura', requestId: 'P-0004', summary: SUMMARIES.in_template });
      assert.deepEqual(JSON.parse(received[1]?.body.toString('utf8') ?? ''), { user: null, requestId: 'P-9999', summary: null });
    },
  );
  for (const m of [reply(500, '{}'), reply(200, 'no es json'), reply(200, '{"kind":"allowed"}'), reply(200, '{"kind":"ok","fields":["x"]}')]) {
    await withServer(m, async (url) => {
      const notices: string[] = [];
      assert.deepEqual(await httpDecider({ url, secret: SECRET, timeMs: 200 }, (l) => notices.push(l)).fields('carla', 'P-0004', SUMMARIES.in_template), []);
      assert.deepEqual(notices, [DECIDER_NOTICE]);
    });
  }
});
