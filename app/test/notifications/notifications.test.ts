import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Event, ManagerEvent, IntakeEvent } from '../../src/contract/index.ts';
import { createNotifications } from '../../src/notifications/index.ts';
import type { Notification } from '../../src/notifications/index.ts';
import { addEvent, fictitiousSource, fictitiousSources } from '../helpers/source.ts';
import type { FictitiousSources } from '../helpers/source.ts';
import { withRepeated, mixedScene } from '../helpers/scene.ts';

const LAURA = 'laura.gomez@empresa.test';
const SOFIA = 'sofia.paz@empresa.test';
const MARTIN = 'martin.ruiz@empresa.test';

const createNotifs = (f: FictitiousSources) => createNotifications({ intake: f.intake, manager: f.manager });

// La bandeja de la escena de notificaciones (05 §6.2), en el orden (en, origen, número, para).
const EXPECTED: readonly Notification[] = [
  { eventId: 'intake:2', requestId: 'P-0004', to: LAURA, at: '2026-12-01T09:01:00.000Z', reason: 'missing_data', status: 'incomplete', missing: ['counterparty'] },
  { eventId: 'manager:3', requestId: 'P-0004', to: LAURA, at: '2026-12-01T09:07:00.000Z', reason: 'taken', status: 'in_template' },
  { eventId: 'manager:3', requestId: 'P-0004', to: SOFIA, at: '2026-12-01T09:07:00.000Z', reason: 'taken', status: 'in_template' },
  { eventId: 'intake:6', requestId: 'P-0004', to: LAURA, at: '2026-12-01T09:11:00.000Z', reason: 'missing_data', status: 'incomplete', missing: ['term'] },
  { eventId: 'intake:6', requestId: 'P-0004', to: SOFIA, at: '2026-12-01T09:11:00.000Z', reason: 'missing_data', status: 'incomplete', missing: ['term'] },
  { eventId: 'manager:6', requestId: 'P-0004', to: LAURA, at: '2026-12-01T09:13:00.000Z', reason: 'completed', status: 'completed' },
  { eventId: 'manager:6', requestId: 'P-0004', to: SOFIA, at: '2026-12-01T09:13:00.000Z', reason: 'completed', status: 'completed' },
  { eventId: 'manager:9', requestId: 'P-0201', to: MARTIN, at: '2026-12-01T09:20:00.000Z', reason: 'taken', status: 'in_drafting' },
];

const baseManager = { source: 'manager', actor: { kind: 'user', id: 'pablo' } } as const;
function takenOf(id: string, requestId: string, commandId: string, at: string): ManagerEvent {
  return { ...baseManager, id, at, requestId, commandId, from: 'in_template', to: 'in_template', action: 'taken' };
}

test('CA-N1: notificaciones lee solo intake y gestor, desde null y luego desde su cursor', async () => {
  const f = fictitiousSources(mixedScene);
  const n = createNotifs(f);
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 20, noRecipient: 1 });
  assert.deepEqual(f.intake.calls, [null]);
  assert.deepEqual(f.manager.calls, [null]);
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(f.intake.calls, [null, 'intake:8']);
  assert.deepEqual(f.manager.calls, [null, 'manager:12']);
  addEvent(f, { id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0201', action: 'referred_to_triage', type: 'supplier' });
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 1 });
  assert.deepEqual(f.intake.calls.at(-1), 'intake:8');
  assert.deepEqual(f.manager.calls.at(-1), 'manager:12');
  assert.equal(f.permissions.calls.length, 0, 'nunca pide nada a la fuente de permisos');
  const empty = fictitiousSources();
  const nv = createNotifs(empty);
  assert.deepEqual(await nv.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(await nv.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(empty.intake.calls, [null, null], 'con la fuente vacía el cursor sigue en null');
  assert.deepEqual(nv.inbox(), []);
});

test('CA-N1: crearNotificaciones no exige la fuente de permisos (typecheck)', () => {
  const intake = fictitiousSource<IntakeEvent>('intake');
  const manager = fictitiousSource<ManagerEvent>('manager');
  const noPermissions = createNotifications({ intake, manager });
  // @ts-expect-error falta la fuente del Gestor
  const noManager = createNotifications({ intake });
  assert.deepEqual(Object.keys(noPermissions).sort(), ['inbox', 'sync']);
  assert.ok(noManager);
});

async function batchInbox(events: readonly Event[]): Promise<readonly Notification[]> {
  const n = createNotifs(fictitiousSources(events));
  await n.sync();
  return n.inbox();
}

test('CA-N2: notificaciones: una tanda, tandas de a uno y repetir sincronizar dan la misma bandeja', async () => {
  const batch = await batchInbox(mixedScene);
  assert.deepEqual(batch, EXPECTED);
  const f = fictitiousSources();
  const n = createNotifs(f);
  for (const h of mixedScene) {
    addEvent(f, h);
    await n.sync();
  }
  assert.deepEqual(n.inbox(), batch);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 0 });
  assert.deepEqual(n.inbox(), batch);
});

test('CA-N2: notificaciones: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no notifica de nuevo', async () => {
  const f = fictitiousSources(withRepeated(mixedScene));
  const n = createNotifs(f);
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 20, noRecipient: 1 });
  assert.deepEqual(n.inbox(), EXPECTED);
  assert.deepEqual(f.manager.calls, [null]);
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 0 });
});

test('CA-N3: notificaciones: cursor_invalido no confirma nada, ni de los otros orígenes', async () => {
  const f = fictitiousSources(mixedScene);
  const n = createNotifs(f);
  await n.sync();
  f.manager.empty();
  f.intake.add({ id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['type'] });
  assert.deepEqual(await n.sync(), { kind: 'invalid_cursor', source: 'manager' });
  assert.deepEqual(n.inbox(), EXPECTED);
  assert.deepEqual(await n.sync(), { kind: 'invalid_cursor', source: 'manager' });
  assert.deepEqual(f.intake.calls.slice(-2), ['intake:8', 'intake:8'], 'el cursor del Intake no avanzó');
  assert.deepEqual(n.inbox(), EXPECTED);
  const g = fictitiousSources(mixedScene);
  const m = createNotifs(g);
  await m.sync();
  g.intake.empty();
  assert.deepEqual(await m.sync(), { kind: 'invalid_cursor', source: 'intake' });
});

test('CA-N4: notificaciones: hecho_invalido no confirma nada', async () => {
  const broken = (h: unknown): Event => h as Event;
  for (const source of ['intake', 'manager'] as const) {
    const f = fictitiousSources(mixedScene);
    const n = createNotifs(f);
    await n.sync();
    if (source === 'intake') {
      f.intake.add(
        { id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['type'] },
        broken({ id: 'intake:10', source: 'intake', at: 'DATE_TRAP', requestId: 'P-0004', action: 'incomplete_request', missing: [] }) as IntakeEvent,
      );
    } else {
      f.manager.add(
        takenOf('manager:13', 'P-0004', 'take2-0004', '2026-12-01T09:30:00.000Z'),
        broken({ ...takenOf('manager:14', 'P-0004', 'take3-0004', '2026-12-01T09:31:00.000Z'), action: 'ACTION_TRAP' }) as ManagerEvent,
      );
    }
    const r = await n.sync();
    assert.deepEqual(r, { kind: 'invalid_event', source });
    assert.doesNotMatch(JSON.stringify(r), /TRAP/);
    assert.deepEqual(n.inbox(), EXPECTED);
    assert.deepEqual(await n.sync(), { kind: 'invalid_event', source }, 'sigue fallando: no confirmó nada');
    assert.deepEqual(n.inbox(), EXPECTED);
  }
});

test('CA-N5: notificaciones: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto', async () => {
  const f = fictitiousSources(mixedScene);
  const n = createNotifs(f);
  const a = n.sync();
  const b = n.sync();
  assert.equal(a, b);
  assert.deepEqual(await a, { kind: 'ok', fresh: 20, noRecipient: 1 });
  assert.deepEqual(f.intake.calls, [null]);
  assert.deepEqual(f.manager.calls, [null]);
  f.intake.add({ id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['type'] });
  f.manager.failure = new Error('x');
  await assert.rejects(n.sync(), /x/);
  assert.deepEqual(n.inbox(), EXPECTED);
  f.manager.failure = null;
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 1 });
  assert.equal(n.inbox().length, 10);
});

test('CA-N6: pedido_incompleto notifica faltan_datos a los solicitantes acumulados, con el mismo pedidoId', async () => {
  const f = fictitiousSources(mixedScene);
  const n = createNotifs(f);
  await n.sync();
  const missing = (id: string) => n.inbox().filter((x) => x.eventId === id);
  assert.deepEqual(missing('intake:2').map((x) => [x.to, x.requestId, x.reason, x.status, x.at]), [
    [LAURA, 'P-0004', 'missing_data', 'incomplete', '2026-12-01T09:01:00.000Z'],
  ]);
  assert.deepEqual(missing('intake:6').map((x) => x.to), [LAURA, SOFIA]);
  assert.equal(n.inbox().filter((x) => x.reason === 'missing_data').length, 3);
  // un solicitante agregado después del hecho no recibe la notificación anterior
  const before = n.inbox();
  f.intake.add(
    { id: 'intake:9', source: 'intake', at: '2026-12-01T09:40:00.000Z', requestId: 'P-0004', action: 'requester_added', requester: 'diego.alvarez@empresa.test', reason: 'thread', confidence: 1 },
    { id: 'intake:10', source: 'intake', at: '2026-12-01T09:41:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['service_scope', 'type'] },
  );
  await n.sync();
  assert.deepEqual(before.filter((x) => x.to === 'diego.alvarez@empresa.test'), []);
  const fresh = n.inbox().filter((x) => x.eventId === 'intake:10');
  assert.deepEqual(fresh.map((x) => x.to), ['diego.alvarez@empresa.test', LAURA, SOFIA]);
  assert.deepEqual(n.inbox().filter((x) => x.to === 'diego.alvarez@empresa.test').map((x) => x.eventId), ['intake:10']);
  assert.deepEqual(fresh.map((x) => (x.reason === 'missing_data' ? x.missing : null)), [['service_scope', 'type'], ['service_scope', 'type'], ['service_scope', 'type']]);
  // el mismo email dado de alta dos veces no duplica la notificación
  f.intake.add(
    { id: 'intake:11', source: 'intake', at: '2026-12-01T09:42:00.000Z', requestId: 'P-0004', action: 'requester_added', requester: LAURA, reason: 'thread', confidence: 1 },
    { id: 'intake:12', source: 'intake', at: '2026-12-01T09:43:00.000Z', requestId: 'P-0004', action: 'incomplete_request', missing: ['term'] },
  );
  await n.sync();
  assert.equal(n.inbox().filter((x) => x.eventId === 'intake:12').length, 3);
});

test('CA-N7: tomado y completado notifican a los solicitantes con alta hasta el hecho y el resto de los hechos no notifica', async () => {
  const f = fictitiousSources(mixedScene);
  const n = createNotifs(f);
  await n.sync();
  assert.deepEqual(n.inbox(), EXPECTED);
  assert.equal(n.inbox().length, 8);
  // el resto de los hechos no genera nada: ni ingresado, ruta_asignada, escalado, listo, datos_pedidos ni version_subida
  assert.deepEqual([...new Set(n.inbox().map((x) => x.eventId))], ['intake:2', 'manager:3', 'intake:6', 'manager:6', 'manager:9']);
  // un segundo tomado de otro requestId (otra persona) es otro cambio real
  f.manager.add(takenOf('manager:13', 'P-0004', 'take2-0004', '2026-12-01T09:30:00.000Z'));
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 1 });
  assert.deepEqual(n.inbox().filter((x) => x.eventId === 'manager:13').map((x) => [x.to, x.reason, x.status]), [
    [LAURA, 'taken', 'in_template'], [SOFIA, 'taken', 'in_template'],
  ]);
  assert.equal(n.inbox().length, 10);
  // un tomado de otro pedido solo notifica a sus solicitantes
  f.manager.add(takenOf('manager:14', 'P-0201', 'take2-0201', '2026-12-01T09:31:00.000Z'));
  await n.sync();
  assert.deepEqual(n.inbox().filter((x) => x.eventId === 'manager:14').map((x) => x.to), [MARTIN]);
  // un tomado anterior al alta del solicitante no lo notifica
  f.manager.add(takenOf('manager:15', 'P-0300', 'take-0300', '2026-12-01T09:40:00.000Z'));
  f.intake.add({ id: 'intake:9', source: 'intake', at: '2026-12-01T09:41:00.000Z', requestId: 'P-0300', action: 'request_created', channel: 'chat', type: 'nda', requester: 'ana.torres@empresa.test' });
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 2, noRecipient: 1 });
  assert.deepEqual(n.inbox().filter((x) => x.requestId === 'P-0300'), []);
});

// P-0500: laura (alta 09:00) y sofia (alta 09:02) en el Intake; un tomado (09:07) y un completado (09:09) en el Gestor.
const ZOE = 'zoe.vega@empresa.test';
const lauraSignup: IntakeEvent = { id: 'intake:1', source: 'intake', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0500', action: 'request_created', channel: 'email', type: 'nda', requester: LAURA };
const sofiaSignup: IntakeEvent = { id: 'intake:2', source: 'intake', at: '2026-12-01T09:02:00.000Z', requestId: 'P-0500', action: 'requester_added', requester: SOFIA, reason: 'thread', confidence: 1 };
const zoeSignup: IntakeEvent = { id: 'intake:3', source: 'intake', at: '2026-12-01T09:08:00.000Z', requestId: 'P-0500', action: 'requester_added', requester: ZOE, reason: 'thread', confidence: 1 };
const taken0500: ManagerEvent = takenOf('manager:1', 'P-0500', 'take-0500', '2026-12-01T09:07:00.000Z');
const completed0500: ManagerEvent = {
  ...baseManager, id: 'manager:2', at: '2026-12-01T09:09:00.000Z', requestId: 'P-0500', commandId: 'complete-0500',
  from: 'ready_for_delivery', to: 'completed', action: 'completed',
};
const pairsOf = (b: readonly Notification[]) => b.map((x) => `${x.eventId}>${x.to}`);

test('CA-N7: un tomado o completado del Gestor notifica al solicitante cuyo alta (anterior) llega en una tanda posterior', async () => {
  const all = [lauraSignup, sofiaSignup, zoeSignup, taken0500, completed0500];
  const single = await batchInbox(all);
  assert.deepEqual(pairsOf(single), ['manager:1>' + LAURA, 'manager:1>' + SOFIA, 'manager:2>' + LAURA, 'manager:2>' + SOFIA, 'manager:2>' + ZOE]);
  // el alta de sofia llega en la tanda 2, con `en` anterior al tomado
  for (const position of ['first_intake', 'first_manager'] as const) {
    const f = fictitiousSources();
    const n = createNotifs(f);
    const batch1 = position === 'first_intake' ? [lauraSignup, taken0500, completed0500] : [taken0500, completed0500];
    for (const h of batch1) addEvent(f, h);
    await n.sync();
    for (const h of position === 'first_intake' ? [sofiaSignup, zoeSignup] : [lauraSignup, sofiaSignup, zoeSignup]) addEvent(f, h);
    assert.deepEqual(await n.sync(), { kind: 'ok', fresh: position === 'first_intake' ? 2 : 3 }, position);
    assert.deepEqual(n.inbox(), single, position);
    assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 0 });
    assert.deepEqual(n.inbox(), single, position);
  }
});

test('CA-N2: notificaciones: la bandeja no depende de cómo se partan las lecturas ni del orden de llegada entre orígenes', async () => {
  const events = [lauraSignup, sofiaSignup, zoeSignup, taken0500, completed0500];
  const single = await batchInbox(events);
  // el orden de cada origen se respeta (cursor), pero entre orígenes llegan intercalados o al revés
  const position: readonly (readonly Event[])[] = [
    [taken0500, completed0500, lauraSignup, sofiaSignup, zoeSignup],
    [taken0500, lauraSignup, completed0500, sofiaSignup, zoeSignup],
    [lauraSignup, sofiaSignup, taken0500, zoeSignup, completed0500],
  ];
  for (const sequence of position) {
    const f = fictitiousSources();
    const n = createNotifs(f);
    for (const h of sequence) {
      addEvent(f, h);
      await n.sync();
    }
    assert.deepEqual(n.inbox(), single);
  }
  // un alta con `en` posterior al hecho del Gestor que llega después sigue sin recibirlo
  const f = fictitiousSources([lauraSignup, taken0500]);
  const n = createNotifs(f);
  await n.sync();
  f.intake.add({ ...zoeSignup, id: 'intake:2' });
  await n.sync();
  assert.deepEqual(pairsOf(n.inbox()), ['manager:1>' + LAURA]);
});

test('CA-N8: sinDestinatario cuenta el hecho en la pasada en que no tiene a nadie y no vuelve a contarlo cuando una alta posterior lo resuelve', async () => {
  const f = fictitiousSources([taken0500]);
  const n = createNotifs(f);
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 1, noRecipient: 1 });
  assert.deepEqual(n.inbox(), []);
  addEvent(f, lauraSignup);
  const r = await n.sync();
  assert.deepEqual(r, { kind: 'ok', fresh: 1 });
  assert.equal('noRecipient' in r, false);
  assert.deepEqual(pairsOf(n.inbox()), ['manager:1>' + LAURA]);
  // en la misma pasada, el alta del Intake se aplica antes que el hecho del Gestor: no cuenta como sin destinatario
  const g = fictitiousSources([lauraSignup, taken0500]);
  assert.deepEqual(await createNotifs(g).sync(), { kind: 'ok', fresh: 2 });
});

test('CA-N8: un hecho del Gestor sin solicitante conocido no notifica y se cuenta una sola vez en sinDestinatario', async () => {
  const f = fictitiousSources(mixedScene);
  const n = createNotifs(f);
  const first = await n.sync();
  assert.deepEqual(first, { kind: 'ok', fresh: 20, noRecipient: 1 });
  assert.deepEqual(n.inbox().filter((x) => x.requestId === 'P-0202'), []);
  const second = await n.sync();
  assert.deepEqual(second, { kind: 'ok', fresh: 0 });
  assert.equal('noRecipient' in second, false);
  // también cuentan pedido_incompleto y completado sin solicitante
  f.intake.add({ id: 'intake:9', source: 'intake', at: '2026-12-01T09:30:00.000Z', requestId: 'P-0202', action: 'incomplete_request', missing: ['term'] });
  f.manager.add({
    ...baseManager, id: 'manager:13', at: '2026-12-01T09:31:00.000Z', requestId: 'P-0202', commandId: 'complete-0202',
    from: 'ready_for_delivery', to: 'completed', action: 'completed',
  });
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 2, noRecipient: 2 });
  assert.deepEqual(await n.sync(), { kind: 'ok', fresh: 0 });
  assert.equal(n.inbox().length, 8);
});

test('CA-N9: la bandeja es una copia congelada y ordenada, y el módulo expone solo sincronizar y bandeja', async () => {
  const n = createNotifs(fictitiousSources(mixedScene));
  await n.sync();
  const b = n.inbox();
  assert.ok(Object.isFrozen(b));
  assert.ok(b.every((x) => Object.isFrozen(x)));
  const withMissing = b.find((x) => x.reason === 'missing_data');
  assert.ok(withMissing !== undefined && withMissing.reason === 'missing_data');
  assert.ok(Object.isFrozen(withMissing.missing));
  assert.throws(() => (b as unknown as unknown[]).push(1), TypeError);
  assert.throws(() => { (b[0] as unknown as Record<string, unknown>)['to'] = 'otro@empresa.test'; }, TypeError);
  assert.throws(() => { delete (b[0] as unknown as Record<string, unknown>)['at']; }, TypeError);
  assert.throws(() => (withMissing.missing as unknown as unknown[]).push('term'), TypeError);
  assert.notEqual(n.inbox(), b, 'cada llamada devuelve una copia');
  assert.deepEqual(n.inbox(), EXPECTED);
  assert.deepEqual(Object.keys(n).sort(), ['inbox', 'sync']);
  assert.ok(Object.isFrozen(n));
  assert.throws(() => { (n as unknown as Record<string, unknown>)['send'] = () => undefined; }, TypeError);
  assert.deepEqual(Object.keys(n).sort(), ['inbox', 'sync']);
  // el `en` es el del hecho: dos corridas con los mismos hechos dan la misma bandeja
  assert.deepEqual(await batchInbox(mixedScene), b);
});

test('CA-N9: la bandeja es [] antes de sincronizar y sus notificaciones tienen exactamente las claves del tipo', async () => {
  const n = createNotifs(fictitiousSources(mixedScene));
  assert.deepEqual(n.inbox(), []);
  await n.sync();
  for (const x of n.inbox()) {
    const expected = x.reason === 'missing_data'
      ? ['at', 'eventId', 'missing', 'reason', 'requestId', 'status', 'to']
      : ['at', 'eventId', 'reason', 'requestId', 'status', 'to'];
    assert.deepEqual(Object.keys(x).sort(), expected);
  }
});

test('CA-N7: si el mismo solicitante vuelve con un alta de `en` menor, vale la más temprana', async () => {
  const lateSignup: IntakeEvent = { ...sofiaSignup, id: 'intake:2', at: '2026-12-01T09:10:00.000Z' };
  const earlySignup: IntakeEvent = { ...sofiaSignup, id: 'intake:3', at: '2026-12-01T09:03:00.000Z' };
  const taken: ManagerEvent = takenOf('manager:1', 'P-0500', 'take-0500', '2026-12-01T09:05:00.000Z');
  const single = await batchInbox([lauraSignup, lateSignup, earlySignup, taken]);
  assert.deepEqual(pairsOf(single), ['manager:1>' + LAURA, 'manager:1>' + SOFIA]);
  // el alta temprana llega en una tanda posterior a la tardía y al hecho del Gestor
  const f = fictitiousSources([lauraSignup, lateSignup, taken]);
  const n = createNotifs(f);
  await n.sync();
  assert.deepEqual(pairsOf(n.inbox()), ['manager:1>' + LAURA]);
  addEvent(f, earlySignup);
  await n.sync();
  assert.deepEqual(n.inbox(), single);
});

test('duplicado: una fusión por duplicado avisa a quien mandó el mensaje; la del hilo no avisa', async () => {
  const f = fictitiousSources();
  const n = createNotifs(f);
  const base = { source: 'intake', requestId: 'P-0700' } as const;
  f.intake.add(
    { ...base, id: 'intake:1', at: '2026-12-01T09:00:00.000Z', action: 'request_created', channel: 'email', type: 'nda', requester: LAURA },
    { ...base, id: 'intake:2', at: '2026-12-01T09:05:00.000Z', action: 'message_associated', channel: 'chat', requester: LAURA, reason: 'thread', confidence: 1 },
    { ...base, id: 'intake:3', at: '2026-12-01T09:06:00.000Z', action: 'message_associated', channel: 'chat', requester: LAURA, reason: 'duplicate', confidence: 0.95 },
    { ...base, id: 'intake:4', at: '2026-12-01T09:07:00.000Z', action: 'message_associated', channel: 'email', requester: SOFIA, reason: 'duplicate', confidence: 0.9 },
    { ...base, id: 'intake:5', at: '2026-12-01T09:07:00.000Z', action: 'requester_added', requester: SOFIA, reason: 'duplicate', confidence: 0.9 },
  );
  await n.sync();
  assert.deepEqual(n.inbox().map((x) => [x.eventId, x.reason, x.to]), [['intake:3', 'duplicate', LAURA], ['intake:4', 'duplicate', SOFIA]]);
});

test('redactarAviso de duplicado nombra el pedido existente y cómo seguirlo, sin contenido', async () => {
  const { draftNotice } = await import('../../src/notifications/index.ts');
  assert.deepEqual(draftNotice({ eventId: 'intake:3', requestId: 'P-0700', to: LAURA, at: '2026-12-01T09:06:00.000Z', reason: 'duplicate' }), {
    title: 'P-0700: ya lo teníamos',
    message: 'Ya teníamos este pedido como P-0700. Sumamos tu mensaje ahí: no hace falta mandarlo de nuevo. Para seguirlo, respondé en ese hilo o mencioná P-0700.\n\nLegales',
  });
});
