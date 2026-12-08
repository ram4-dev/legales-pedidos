import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND_TYPES, decide, fingerprintOf } from '../../src/contract/index.ts';
import { USERS, fictitiousContext } from '../fake-permissions.ts';
import type { ManagerCommand, Decision, ManagerStatus, ManagerRequest, Track, CommandType } from '../../src/contract/index.ts';

const NOW = '2026-12-02T10:00:00.000Z';
const OTHER_NOW = '2026-12-09T18:30:00.000Z';
const ctx = fictitiousContext(NOW);
const ID = 'P-0004';
let n = 0;
const rid = (): string => `req-${(n += 1)}`;

// Un pedido en cada estado, con su responsable. Solo las de ruta tienen la cola vacía de responsable si se pide.
function requestIn(status: ManagerStatus, assignee: string | null = null): ManagerRequest {
  const base = { id: ID, type: 'nda', missing: [], applied: [] } as const;
  switch (status) {
    case 'in_triage': return { ...base, status };
    case 'in_template':
    case 'in_drafting':
    case 'in_specialized_review': return { ...base, status, assignee };
    case 'ready_for_delivery':
    case 'completed': return { ...base, status, track: 'template', assignee: assignee ?? 'carla' };
  }
}
const OWNER: Readonly<Record<ManagerStatus, string>> = {
  in_triage: 'carla', in_template: 'carla', in_drafting: 'julia', in_specialized_review: 'tomas', ready_for_delivery: 'carla', completed: 'carla',
};
const own = (status: ManagerStatus): ManagerRequest => requestIn(status, OWNER[status]);

function applied(d: Decision): Extract<Decision, { kind: 'applied' }> {
  assert.equal(d.kind, 'applied', JSON.stringify(d));
  if (d.kind !== 'applied') throw new Error('no aplicado');
  return d;
}
type SimpleCommand = Extract<ManagerCommand, { readonly type: 'take' | 'escalate' | 'mark_ready' | 'complete' }>;
const cmd = (type: SimpleCommand['type'], by: string): SimpleCommand => ({ type, commandId: rid(), requestId: ID, by });

// --- CA-C18 ---
interface Row {
  readonly name: string; readonly before: ManagerRequest | undefined; readonly command: ManagerCommand;
  readonly status: ManagerStatus; readonly assignee?: string | null; readonly track?: Track;
  readonly from: ManagerStatus | null; readonly actor: 'manager' | 'triage' | string;
}
const ROWS: readonly Row[] = [
  { name: '(no existe) + ingresar → in_triage', before: undefined, command: { type: 'enter', commandId: rid(), requestId: ID, requestType: 'nda' },
    status: 'in_triage', from: null, actor: 'manager' },
  { name: 'in_triage + asignar_ruta plantilla → en_plantilla', before: requestIn('in_triage'), command: { type: 'assign_track', commandId: rid(), requestId: ID, track: 'template' },
    status: 'in_template', assignee: null, from: 'in_triage', actor: 'triage' },
  { name: 'in_triage + asignar_ruta redaccion → en_redaccion', before: requestIn('in_triage'), command: { type: 'assign_track', commandId: rid(), requestId: ID, track: 'drafting' },
    status: 'in_drafting', assignee: null, from: 'in_triage', actor: 'triage' },
  { name: 'in_triage + asignar_ruta revision_especializada → en_revision_especializada', before: requestIn('in_triage'),
    command: { type: 'assign_track', commandId: rid(), requestId: ID, track: 'specialized_review' },
    status: 'in_specialized_review', assignee: null, from: 'in_triage', actor: 'triage' },
  { name: 'en_plantilla + escalar → en_revision_especializada', before: own('in_template'), command: cmd('escalate', 'carla'),
    status: 'in_specialized_review', assignee: null, from: 'in_template', actor: 'carla' },
  { name: 'en_plantilla + marcar_listo → listo_para_entrega', before: own('in_template'), command: cmd('mark_ready', 'carla'),
    status: 'ready_for_delivery', assignee: 'carla', track: 'template', from: 'in_template', actor: 'carla' },
  { name: 'en_redaccion + marcar_listo → listo_para_entrega', before: own('in_drafting'), command: cmd('mark_ready', 'julia'),
    status: 'ready_for_delivery', assignee: 'julia', track: 'drafting', from: 'in_drafting', actor: 'julia' },
  { name: 'en_revision_especializada + marcar_listo → listo_para_entrega', before: own('in_specialized_review'), command: cmd('mark_ready', 'tomas'),
    status: 'ready_for_delivery', assignee: 'tomas', track: 'specialized_review', from: 'in_specialized_review', actor: 'tomas' },
  { name: 'listo_para_entrega + completar → completado', before: own('ready_for_delivery'), command: cmd('complete', 'carla'),
    status: 'completed', assignee: 'carla', track: 'template', from: 'ready_for_delivery', actor: 'carla' },
];
for (const f of ROWS) {
  test(`CA-C18: ${f.name}`, () => {
    const frozen = f.before === undefined ? undefined : structuredClone(f.before);
    const r = applied(decide(f.before, f.command, ctx));
    assert.equal(r.request.status, f.status);
    if (f.assignee !== undefined) assert.equal('assignee' in r.request ? r.request.assignee : undefined, f.assignee);
    if (f.track !== undefined) assert.equal('track' in r.request ? r.request.track : undefined, f.track);
    assert.equal(r.event.from, f.from);
    assert.equal(r.event.to, f.status);
    assert.equal(r.event.commandId, f.command.commandId);
    assert.equal(r.event.requestId, ID);
    assert.equal(r.event.at, NOW);
    assert.equal('id' in r.event, false);
    assert.deepEqual(r.event.actor, f.actor === 'manager' || f.actor === 'triage' ? { kind: 'module', module: f.actor } : { kind: 'user', id: f.actor });
    assert.deepEqual(r.request.applied.at(-1), { commandId: f.command.commandId, fingerprint: fingerprintOf(f.command) });
    assert.deepEqual(f.before, frozen);
  });
}

// --- CA-C19 ---
test('CA-C19: tomar, pedir_datos y subir_version no cambian el estado y el hecho tiene de === a', () => {
  const take = applied(decide(requestIn('in_template'), cmd('take', 'carla'), ctx));
  assert.equal(take.request.status, 'in_template');
  assert.equal('assignee' in take.request ? take.request.assignee : undefined, 'carla');
  assert.equal(take.event.action, 'taken');
  assert.equal(take.event.from, 'in_template');
  assert.equal(take.event.to, 'in_template');

  const before = own('in_drafting');
  const request = applied(decide(before, { type: 'request_data', commandId: rid(), requestId: ID, by: 'julia', missing: ['term'] }, ctx));
  assert.equal(request.request.status, 'in_drafting');
  assert.deepEqual(request.request.missing, ['term']);
  assert.equal('assignee' in request.request ? request.request.assignee : undefined, 'julia');
  assert.equal(request.event.from, request.event.to);

  const upload = applied(decide(before, { type: 'upload_version', commandId: rid(), requestId: ID, by: 'julia', sha256: 'a'.repeat(64), bytes: 10 }, ctx));
  assert.equal(upload.request.status, 'in_drafting');
  assert.deepEqual({ ...upload.request, applied: [] }, { ...before, applied: [] });
  assert.equal(upload.request.applied.length, 1);
  assert.equal(upload.event.action, 'version_uploaded');
  assert.equal(upload.event.from, upload.event.to);
});

// --- CA-C20 (matriz literal, no derivada de ESTADOS_DONDE_VALE) ---
const INVALID: readonly (readonly [CommandType, readonly ManagerStatus[]])[] = [
  ['assign_track', ['in_template', 'in_drafting', 'in_specialized_review', 'ready_for_delivery', 'completed']],
  ['take', ['in_triage', 'ready_for_delivery', 'completed']],
  ['escalate', ['in_triage', 'in_drafting', 'in_specialized_review', 'ready_for_delivery', 'completed']],
  ['request_data', ['in_triage', 'ready_for_delivery', 'completed']],
  ['upload_version', ['in_triage', 'ready_for_delivery', 'completed']],
  ['mark_ready', ['in_triage', 'ready_for_delivery', 'completed']],
  ['complete', ['in_triage', 'in_template', 'in_drafting', 'in_specialized_review', 'completed']],
];
function commandOf(type: CommandType, by: string): ManagerCommand {
  const base = { commandId: rid(), requestId: ID };
  switch (type) {
    case 'enter': return { ...base, type, requestType: 'nda' };
    case 'assign_track': return { ...base, type, track: 'template' };
    case 'request_data': return { ...base, type, by, missing: ['term'] };
    case 'upload_version': return { ...base, type, by, sha256: 'b'.repeat(64), bytes: 1 };
    default: return { ...base, type, by };
  }
}
for (const [command, statuses] of INVALID) {
  for (const status of statuses) {
    test(`CA-C20: ${status} + ${command} da transicion_invalida`, () => {
      const d = decide(own(status), commandOf(command, OWNER[status]), ctx);
      assert.deepEqual(d, { kind: 'error', error: 'invalid_transition', status, command });
    });
  }
}

// --- CA-C21 ---
test('CA-C21: usuario_desconocido, no_es_de_legales, otra_tarea, ya_tomado y no_es_responsable', () => {
  const inTemplate = own('in_template');
  const noOwner = requestIn('in_template');
  assert.deepEqual(decide(inTemplate, cmd('take', 'nobody'), ctx), { kind: 'error', error: 'unknown_user' });
  for (const by of ['laura', 'beto']) {
    assert.deepEqual(decide(inTemplate, cmd('take', by), ctx), { kind: 'error', error: 'not_legal' }, by);
  }
  assert.deepEqual(decide(noOwner, cmd('take', 'julia'), ctx), { kind: 'error', error: 'other_task', task: 'drafting', track: 'template' });
  assert.deepEqual(decide(inTemplate, cmd('take', 'pablo'), ctx), { kind: 'error', error: 'already_taken', assignee: 'carla' });
  for (const type of ['escalate', 'mark_ready'] as const) {
    assert.deepEqual(decide(inTemplate, cmd(type, 'pablo'), ctx), { kind: 'error', error: 'not_assignee' }, type);
    assert.deepEqual(decide(noOwner, cmd(type, 'carla'), ctx), { kind: 'error', error: 'not_assignee' }, `${type} sin responsable`);
  }
  assert.deepEqual(decide(inTemplate, commandOf('request_data', 'pablo'), ctx), { kind: 'error', error: 'not_assignee' });
  assert.deepEqual(decide(inTemplate, commandOf('upload_version', 'pablo'), ctx), { kind: 'error', error: 'not_assignee' });
  for (const type of ['request_data', 'upload_version'] as const) {
    assert.deepEqual(decide(noOwner, commandOf(type, 'carla'), ctx), { kind: 'error', error: 'not_assignee' }, `${type} sin responsable`);
  }
  assert.deepEqual(decide(own('ready_for_delivery'), cmd('complete', 'pablo'), ctx), { kind: 'error', error: 'not_assignee' });
});

test('CA-C21: tomar lo propio e ingresar lo existente dan sin_cambio ya_estaba; lo inexistente da pedido_inexistente', () => {
  const inTemplate = own('in_template');
  assert.deepEqual(decide(inTemplate, cmd('take', 'carla'), ctx), { kind: 'no_change', reason: 'already_there', request: inTemplate });
  const existing = requestIn('in_triage');
  assert.deepEqual(decide(existing, commandOf('enter', 'x'), ctx), { kind: 'no_change', reason: 'already_there', request: existing });
  for (const type of COMMAND_TYPES.filter((t) => t !== 'enter')) {
    assert.deepEqual(decide(undefined, commandOf(type, 'carla'), ctx), { kind: 'error', error: 'nonexistent_request' }, type);
  }
});

// --- CA-C22 ---
test('CA-C22: escalar deja el pedido en la cola de revisión; carla no puede tomarlo y tomas sí', () => {
  const before: ManagerRequest = { ...own('in_template'), missing: ['term'] };
  const escalated = applied(decide(before, cmd('escalate', 'carla'), ctx)).request;
  assert.equal(escalated.status, 'in_specialized_review');
  assert.equal('assignee' in escalated ? escalated.assignee : 'x', null);
  assert.deepEqual(escalated.missing, ['term']);
  assert.deepEqual(decide(escalated, cmd('take', 'carla'), ctx), { kind: 'error', error: 'other_task', task: 'template', track: 'specialized_review' });
  const taken = applied(decide(escalated, cmd('take', 'tomas'), ctx)).request;
  assert.equal('assignee' in taken ? taken.assignee : 'x', 'tomas');
});

// --- CA-C23 ---
test('CA-C23: pedir_datos normaliza, repetirlo da ya_estaba, [] borra y marcar_listo con falta da faltan_datos', () => {
  const request = (p: ManagerRequest, missing: readonly ('term' | 'counterparty')[]): Decision =>
    decide(p, { type: 'request_data', commandId: rid(), requestId: ID, by: 'carla', missing }, ctx);
  const r = applied(request(own('in_template'), ['term', 'counterparty', 'term']));
  assert.deepEqual(r.request.missing, ['counterparty', 'term']);
  assert.ok(r.event.action === 'data_requested' && JSON.stringify(r.event.missing) === JSON.stringify(['counterparty', 'term']));
  for (const list of [['counterparty', 'term'], ['term', 'counterparty'], ['term', 'term', 'counterparty']] as const) {
    assert.deepEqual(request(r.request, list), { kind: 'no_change', reason: 'already_there', request: r.request }, list.join());
  }
  assert.deepEqual(decide(r.request, cmd('mark_ready', 'carla'), ctx), { kind: 'error', error: 'missing_data', missing: ['counterparty', 'term'] });
  const clean = applied(request(r.request, []));
  assert.deepEqual(clean.request.missing, []);
  assert.equal(applied(decide(clean.request, cmd('mark_ready', 'carla'), ctx)).request.status, 'ready_for_delivery');
});

// --- CA-C24 ---
const REPEATED_CASES: readonly (readonly [string, ManagerRequest | undefined, ManagerCommand])[] = [
  ['enter', undefined, { type: 'enter', commandId: 'r-ing', requestId: ID, requestType: 'nda' }],
  ['assign_track', requestIn('in_triage'), { type: 'assign_track', commandId: 'r-asig', requestId: ID, track: 'drafting' }],
  ['take', requestIn('in_template'), { type: 'take', commandId: 'r-tom', requestId: ID, by: 'carla' }],
  ['escalate', own('in_template'), { type: 'escalate', commandId: 'r-esc', requestId: ID, by: 'carla' }],
  ['request_data', own('in_template'), { type: 'request_data', commandId: 'r-ped', requestId: ID, by: 'carla', missing: ['term'] }],
  ['upload_version', own('in_template'), { type: 'upload_version', commandId: 'r-sub', requestId: ID, by: 'carla', sha256: 'c'.repeat(64), bytes: 5 }],
  ['mark_ready', own('in_template'), { type: 'mark_ready', commandId: 'r-lis', requestId: ID, by: 'carla' }],
  ['complete', own('ready_for_delivery'), { type: 'complete', commandId: 'r-com', requestId: ID, by: 'carla' }],
];
for (const [name, before, command] of REPEATED_CASES) {
  test(`CA-C24: ${name} repetido con el mismo requestId da sin_cambio repetido y el mismo pedido`, () => {
    const first = applied(decide(before, command, ctx));
    const second = decide(first.request, command, fictitiousContext(OTHER_NOW));
    assert.deepEqual(second, { kind: 'no_change', reason: 'repeated', request: first.request });
    assert.equal('event' in second, false);
  });
}

test('CA-C24: un requestId repetido después de que el pedido avanzó sigue siendo repetido', () => {
  const take = cmd('take', 'carla');
  const p1 = applied(decide(requestIn('in_template'), take, ctx)).request;
  const p2 = applied(decide(p1, cmd('mark_ready', 'carla'), ctx)).request;
  assert.equal(p2.status, 'ready_for_delivery');
  assert.deepEqual(decide(p2, take, ctx), { kind: 'no_change', reason: 'repeated', request: p2 });
});

test('CA-C24: el mismo requestId con otro contenido da request_id_reusado', () => {
  const reused = { kind: 'error', error: 'command_id_reused' };
  const take = cmd('take', 'carla');
  const p = applied(decide(requestIn('in_template'), take, ctx)).request;
  assert.deepEqual(decide(p, { ...take, by: 'pablo' }, ctx), reused);
  const track = applied(decide(requestIn('in_triage'), { type: 'assign_track', commandId: 'rr', requestId: ID, track: 'template' }, ctx)).request;
  assert.deepEqual(decide(track, { type: 'assign_track', commandId: 'rr', requestId: ID, track: 'drafting' }, ctx), reused);
  const request = applied(decide(own('in_template'), { type: 'request_data', commandId: 'rf', requestId: ID, by: 'carla', missing: ['term'] }, ctx)).request;
  assert.deepEqual(decide(request, { type: 'request_data', commandId: 'rf', requestId: ID, by: 'carla', missing: ['counterparty'] }, ctx), reused);
  // otro tipo de comando con el mismo requestId también es otro contenido
  assert.deepEqual(decide(p, { ...take, type: 'escalate' }, ctx), reused);
});

test('CA-C24: huellaDe ignora requestId y el orden de faltan', () => {
  const a = cmd('take', 'carla');
  assert.equal(fingerprintOf(a), fingerprintOf({ ...a, commandId: 'other' }));
  assert.notEqual(fingerprintOf(a), fingerprintOf({ ...a, by: 'pablo' }));
  const f = (missing: readonly ('term' | 'counterparty')[]): ManagerCommand => ({ type: 'request_data', commandId: rid(), requestId: ID, by: 'carla', missing });
  assert.equal(fingerprintOf(f(['term', 'counterparty'])), fingerprintOf(f(['counterparty', 'term', 'term'])));
  assert.notEqual(fingerprintOf(f(['term'])), fingerprintOf(f(['counterparty'])));
  assert.notEqual(fingerprintOf(commandOf('take', 'carla')), fingerprintOf(commandOf('escalate', 'carla')));
  assert.equal(typeof fingerprintOf(commandOf('upload_version', 'carla')), 'string');
});

// --- CA-C25 ---
function freeze<T>(x: T): T {
  if (typeof x === 'object' && x !== null) {
    for (const v of Object.values(x)) freeze(v);
    Object.freeze(x);
  }
  return x;
}
test('CA-C25: decidir nunca lanza, no muta sus argumentos y es determinista en todo estado × comando × usuario', () => {
  const statuses: readonly (ManagerStatus | 'not_exists')[] = [
    'not_exists', 'in_triage', 'in_template', 'in_drafting', 'in_specialized_review', 'ready_for_delivery', 'completed',
  ];
  const users = [...USERS.map((u) => u.id), 'nobody'];
  let cases = 0;
  for (const status of statuses) {
    for (const type of COMMAND_TYPES) {
      for (const by of users) {
        for (const assignee of [null, 'carla']) {
          const request = status === 'not_exists' ? undefined : freeze(requestIn(status, assignee));
          const command = freeze(commandOf(type, by));
          const a = decide(request, command, ctx);
          const b = decide(request, command, ctx);
          assert.ok(['applied', 'no_change', 'error'].includes(a.kind));
          assert.deepEqual(a, b);
          cases += 1;
        }
      }
    }
  }
  assert.equal(cases, 7 * 8 * 12 * 2);
});

// --- CA-C26 ---
test('CA-C26: con varias reglas violadas devuelve el primer error del orden fijo', () => {
  const error = (e: string): object => ({ kind: 'error', error: e });
  const triage = requestIn('in_triage');
  // usuario que no es de Legales antes que transición inválida
  assert.deepEqual(decide(triage, cmd('complete', 'beto'), ctx), error('not_legal'));
  // usuario desconocido antes que transición inválida
  assert.deepEqual(decide(triage, cmd('complete', 'nobody'), ctx), error('unknown_user'));
  // pedido inexistente antes que usuario
  assert.deepEqual(decide(undefined, cmd('take', 'nobody'), ctx), error('nonexistent_request'));
  // requestId reusado antes que todo lo demás
  const base = applied(decide(triage, { type: 'assign_track', commandId: 'reuse', requestId: ID, track: 'template' }, ctx)).request;
  assert.deepEqual(decide(base, { type: 'take', commandId: 'reuse', requestId: ID, by: 'beto' }, ctx), error('command_id_reused'));
  // transición inválida antes que tarea
  assert.deepEqual(decide(triage, cmd('take', 'julia'), ctx), { kind: 'error', error: 'invalid_transition', status: 'in_triage', command: 'take' });
  // tarea antes que responsable
  assert.deepEqual(decide(own('in_template'), cmd('take', 'julia'), ctx), { kind: 'error', error: 'other_task', task: 'drafting', track: 'template' });
  // responsable antes que qué falta
  const withMissing: ManagerRequest = { ...own('in_template'), missing: ['term'] };
  assert.deepEqual(decide(withMissing, cmd('mark_ready', 'pablo'), ctx), error('not_assignee'));
  assert.deepEqual(decide(withMissing, cmd('mark_ready', 'carla'), ctx), { kind: 'error', error: 'missing_data', missing: ['term'] });
});

test('CA-F5: decidir con por irene (admin) da no_es_de_legales', () => {
  const r = decide(requestIn('in_template', null), commandOf('take', 'irene'), ctx);
  assert.equal(r.kind, 'error');
  assert.equal(r.kind === 'error' ? r.error : '', 'not_legal');
});
