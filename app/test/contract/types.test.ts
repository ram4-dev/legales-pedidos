import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AREAS, STATUSES_IN_TRACK, MANAGER_STATUSES, INTAKE_STATUSES, REQUEST_STATUSES, STATUS_OF, FIELD_NAMES, ROLES, TRACKS, TRACK_OF,
  SUMMARIES, isAdmin, isLegal, isStatusInTrack, internalLink, normalizeMissing,
} from '../../src/contract/index.ts';
import type {
  Area, VisibleField, ManagerStatus, RequestStatus, Missing, RequestSummary, EventSource, ManagerEvent, IntakeEvent, PermissionsEvent, StatusRead, EventRead, InternalLink, Source, LegalPerson, DocumentRepository, UploadResult, Role, RoleOnRequest, Track, User,
  DocumentVersion, ManagerCommand, Decision, ManagerError, Manager, ManagerRequest,
} from '../../src/contract/index.ts';

const noRepeated = (xs: readonly string[]): boolean => new Set(xs).size === xs.length;

test('CA-C6: estados, rutas, roles, áreas, orígenes y faltantes rechazan valores fuera del conjunto (typecheck)', () => {
  // @ts-expect-error ruta fuera del conjunto
  const track: Track = 'other';
  // @ts-expect-error estado de Gestor fuera del conjunto
  const manager: ManagerStatus = 'received';
  // @ts-expect-error estado de pedido fuera del conjunto
  const request: RequestStatus = 'closed';
  // @ts-expect-error área fuera del conjunto
  const area: Area = 'legal';
  // @ts-expect-error rol fuera del conjunto
  const role: Role = 'superuser';
  // @ts-expect-error faltante fuera del conjunto
  const missing: Missing = 'phone';
  // @ts-expect-error origen fuera del conjunto
  const source: Source = 'front';
  // @ts-expect-error la clase de LecturaHechos es cerrada
  const read: EventRead<string> = { kind: 'error' };
  // @ts-expect-error rol sobre el pedido fuera del conjunto
  const roleOn: RoleOnRequest = 'admin';
  // @ts-expect-error campo visible fuera del conjunto
  const field: VisibleField = 'comments';
  // @ts-expect-error la clase de ResultadoSubida es cerrada
  const upload: UploadResult = { kind: 'failure' };
  // @ts-expect-error el error de subida es cerrado
  const uploadError: UploadResult = { kind: 'error', error: 'full_disk' };
  assert.ok(track && manager && request && area && role && missing && source && read && roleOn && field && upload && uploadError);
});

test('CA-C6: PedidoGestor y Usuario rechazan combinaciones inválidas (typecheck)', () => {
  // @ts-expect-error una persona de Legales exige tarea
  const noTask: LegalPerson = { id: 'x', email: 'x@empresa.test', name: 'X', role: 'legal' };
  const otherRequester: User = {
    id: 'y', email: 'y@empresa.test', name: 'Y', role: 'requester',
    // @ts-expect-error un solicitante no puede tener área otra
    area: 'other',
  };
  const base = { id: 'P-0001', type: 'nda', missing: [], applied: [] } as const;
  // @ts-expect-error completado exige responsable y ruta
  const completedWithoutAssignee: ManagerRequest = { ...base, status: 'completed', track: 'template' };
  // @ts-expect-error completado exige ruta
  const completedWithoutTrack: ManagerRequest = { ...base, status: 'completed', assignee: 'carla' };
  // @ts-expect-error in_triage no tiene responsable
  const triageWithAssignee: ManagerRequest = { ...base, status: 'in_triage', assignee: 'carla' };
  // @ts-expect-error in_triage no tiene ruta
  const triageWithTrack: ManagerRequest = { ...base, status: 'in_triage', track: 'template' };
  // @ts-expect-error un pedido en ruta exige responsable (o null)
  const inTrackWithoutAssignee: ManagerRequest = { ...base, status: 'in_template' };
  // @ts-expect-error el Intake no es un estado del Gestor
  const intakeStatus: ManagerRequest = { ...base, status: 'received' };
  const inQueue: ManagerRequest = { ...base, status: 'in_template', assignee: null };
  assert.ok(noTask && otherRequester && inQueue);
  assert.ok(completedWithoutAssignee && completedWithoutTrack && triageWithAssignee && triageWithTrack && inTrackWithoutAssignee && intakeStatus);
});

test('CA-C7: las listas no tienen repetidos, ESTADOS_PEDIDO son 2 + 6 y RUTA_DE y ESTADO_DE son inversas', () => {
  for (const list of [TRACKS, STATUSES_IN_TRACK, MANAGER_STATUSES, REQUEST_STATUSES, FIELD_NAMES, AREAS, ROLES]) {
    assert.ok(noRepeated(list));
  }
  assert.equal(INTAKE_STATUSES.length, 2);
  assert.equal(MANAGER_STATUSES.length, 6);
  assert.equal(REQUEST_STATUSES.length, 8);
  assert.deepEqual(REQUEST_STATUSES, [...INTAKE_STATUSES, ...MANAGER_STATUSES]);
  assert.equal(TRACKS.length, 3);
  for (const track of TRACKS) assert.equal(TRACK_OF[STATUS_OF[track]], track);
  for (const status of STATUSES_IN_TRACK) assert.equal(STATUS_OF[TRACK_OF[status]], status);
  assert.deepEqual(MANAGER_STATUSES.filter(isStatusInTrack), [...STATUSES_IN_TRACK]);
});

test('normalizarFaltantes quita repetidos, ordena como NOMBRES_CAMPO y devuelve un array nuevo', () => {
  const entry: readonly Missing[] = ['term', 'counterparty', 'term'];
  const r = normalizeMissing(entry);
  assert.deepEqual(r, ['counterparty', 'term']);
  assert.notEqual(r, entry);
  assert.deepEqual(entry, ['term', 'counterparty', 'term']);
  assert.deepEqual(normalizeMissing([]), []);
});

test('Admin es un Usuario válido y esAdmin lo distingue', () => {
  const admin: User = { id: 'irene', email: 'irene.blanco@empresa.test', name: 'Irene', role: 'admin' };
  const legal: User = { id: 'carla', email: 'carla.rios@empresa.test', name: 'Carla', role: 'legal', task: 'template' };
  assert.equal(isAdmin(admin), true);
  assert.equal(isAdmin(legal), false);
  assert.deepEqual([...ROLES], ['requester', 'legal', 'employee', 'admin']);
});

test('esDeLegales distingue a Legales por rol', () => {
  const legal: User = { id: 'carla', email: 'carla.rios@empresa.test', name: 'Carla', role: 'legal', task: 'template' };
  const employee: User = { id: 'beto', email: 'beto.sosa@empresa.test', name: 'Beto', role: 'employee', area: 'other' };
  assert.equal(isLegal(legal), true);
  assert.equal(isLegal(employee), false);
});

test('CA-C6: los hechos de los tres orígenes rechazan claves de contenido (typecheck)', () => {
  const baseIntake = { id: 'intake:1', source: 'intake', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001' } as const;
  const intake: IntakeEvent = { ...baseIntake, action: 'referred_to_triage', type: 'nda' };
  // @ts-expect-error el hecho del Intake no lleva cuerpo
  const withBody: IntakeEvent = { ...intake, body: 'x' };
  // @ts-expect-error ni asunto
  const withSubject: IntakeEvent = { ...intake, subject: 'x' };
  // @ts-expect-error ni campos
  const withFields: IntakeEvent = { ...intake, fields: {} };
  // @ts-expect-error ni adjuntos
  const withAttachments: IntakeEvent = { ...intake, attachments: [] };
  // @ts-expect-error ni texto
  const withText: IntakeEvent = { ...intake, text: 'x' };
  // @ts-expect-error ni idOrigen
  const withSourceId: IntakeEvent = { ...intake, sourceId: 'x' };

  const manager: ManagerEvent = {
    id: 'manager:1', source: 'manager', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001', commandId: 'r1',
    actor: { kind: 'module', module: 'manager' }, from: null, to: 'in_triage', action: 'entered', type: 'nda',
  };
  // @ts-expect-error el hecho del Gestor no lleva cuerpo
  const managerWithBody: ManagerEvent = { ...manager, body: 'x' };
  // @ts-expect-error ni adjuntos
  const managerWithAttachments: ManagerEvent = { ...manager, attachments: [] };

  const permissions: PermissionsEvent = {
    id: 'permissions:1', source: 'permissions', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001', user: 'laura', action: 'access_allowed',
  };
  // @ts-expect-error el hecho de permisos no lleva texto
  const permissionsWithText: PermissionsEvent = { ...permissions, text: 'x' };
  // @ts-expect-error ni asunto
  const permissionsWithSubject: PermissionsEvent = { ...permissions, subject: 'x' };

  assert.ok(withBody && withSubject && withFields && withAttachments && withText && withSourceId);
  assert.ok(managerWithBody && managerWithAttachments && permissionsWithText && permissionsWithSubject);
});

test('CA-C30: RepositorioDocumentos tiene una vigente, link interno y resultados como valores (typecheck)', async () => {
  const v: DocumentVersion = {
    requestId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 3, uploadedBy: 'carla', at: '2026-12-01T09:00:00.000Z', link: internalLink('P-0004', 1),
  };
  // @ts-expect-error un https:// no es un LinkInterno
  const publicDir: InternalLink = 'https://example.empresa.test/doc';
  // @ts-expect-error ni siquiera dentro de una versión
  const withHttps: DocumentVersion = { ...v, link: 'https://example.empresa.test/doc' };
  const repo: DocumentRepository = {
    uploadVersion: async () => ({ kind: 'upload', version: v }),
    current: async () => v,
    history: async () => [v],
    content: async () => new Uint8Array([1, 2, 3]),
  };
  // la vigente es una sola versión, no una lista
  const current: DocumentVersion | undefined = await repo.current('P-0004');
  assert.equal(current?.version, 1);
  const r = await repo.uploadVersion({ commandId: 'r1', requestId: 'P-0004', by: 'carla', content: new Uint8Array([1]) });
  assert.equal(r.kind, 'upload');
  const empty: UploadResult = { kind: 'error', error: 'empty_content' };
  const repeated: UploadResult = { kind: 'no_change', reason: 'repeated', version: v };
  assert.ok(publicDir && withHttps && empty && repeated);
});

test('CA-C30: linkInterno arma interno:documentos/<pedido>/v<n>', () => {
  assert.equal(internalLink('P-0001', 2), 'internal:documents/P-0001/v2');
  assert.equal(internalLink('P-0004', 10), 'internal:documents/P-0004/v10');
});

test('CA-C31: las interfaces entre módulos devuelven Promise y una LecturaEstado en memoria sobre FICHAS funciona', async () => {
  const read: StatusRead = {
    summary: async (id) => Object.values(SUMMARIES).find((f) => f.id === id),
  };
  const p: Promise<RequestSummary | undefined> = read.summary('P-0004');
  assert.ok(p instanceof Promise);
  assert.equal((await p)?.status, 'in_template');
  assert.equal(await read.summary('P-9999'), undefined);
  // FichaEstado.estado acepta estados del Intake y del Gestor
  const statuses: readonly RequestStatus[] = [SUMMARIES.received.status, SUMMARIES.completed.status];
  assert.equal(statuses.length, 2);
  const source: EventSource<string> = { readSince: async () => ({ kind: 'invalid_cursor' }) };
  assert.ok(source.readSince(null) instanceof Promise);
});

test('CA-C6: todo ComandoGestor exige requestId y los resultados son uniones por clase (typecheck)', () => {
  // @ts-expect-error ingresar exige requestId
  const enter: ManagerCommand = { type: 'enter', requestId: 'P-1', requestType: 'nda' };
  // @ts-expect-error asignar_ruta exige requestId
  const assign: ManagerCommand = { type: 'assign_track', requestId: 'P-1', track: 'template' };
  // @ts-expect-error tomar exige requestId
  const take: ManagerCommand = { type: 'take', requestId: 'P-1', by: 'carla' };
  // @ts-expect-error pedir_datos exige requestId
  const request: ManagerCommand = { type: 'request_data', requestId: 'P-1', by: 'carla', missing: [] };
  // @ts-expect-error subir_version exige requestId
  const upload: ManagerCommand = { type: 'upload_version', requestId: 'P-1', by: 'carla', sha256: 'a', bytes: 1 };
  // @ts-expect-error el tipo de comando es cerrado
  const other: ManagerCommand = { type: 'remove', commandId: 'r', requestId: 'P-1', by: 'carla' };
  // @ts-expect-error la clase de Decision es cerrada
  const kind: Decision = { kind: 'failure' };
  // @ts-expect-error el error de ErrorGestor es cerrado
  const error: ManagerError = { error: 'unknown' };
  // @ts-expect-error un error es de clase error y lleva su motivo
  const noError: Decision = { kind: 'error' };
  assert.ok(enter && assign && take && request && upload && other && kind && error && noError);
  // una unión por clase se estrecha sin campos auxiliares
  const describe = (d: Decision): string => (d.kind === 'applied' ? d.event.action : d.kind === 'no_change' ? d.reason : d.error);
  assert.equal(describe({ kind: 'error', error: 'not_assignee' }), 'not_assignee');
});

test('CA-C31: Gestor extiende FuenteHechos<HechoGestor> y devuelve Promise (typecheck)', async () => {
  const manager: Manager = {
    readSince: async () => ({ kind: 'ok', events: [], cursor: null }),
    run: async () => ({ kind: 'error', error: 'nonexistent_request' }),
    queue: async () => [],
  };
  const source: EventSource<ManagerEvent> = manager;
  assert.ok(source.readSince(null) instanceof Promise);
  assert.ok(manager.run({ type: 'complete', commandId: 'r', requestId: 'P-1', by: 'carla' }) instanceof Promise);
  assert.deepEqual(await manager.queue('template'), []);
});
