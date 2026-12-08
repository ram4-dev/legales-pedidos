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

test('CA-C6: statuses, tracks, roles, areas, sources and missing fields reject values outside the set (typecheck)', () => {
  // @ts-expect-error track outside the set
  const track: Track = 'other';
  // @ts-expect-error Manager status outside the set
  const manager: ManagerStatus = 'received';
  // @ts-expect-error request status outside the set
  const request: RequestStatus = 'closed';
  // @ts-expect-error area outside the set
  const area: Area = 'legal';
  // @ts-expect-error role outside the set
  const role: Role = 'superuser';
  // @ts-expect-error missing field outside the set
  const missing: Missing = 'phone';
  // @ts-expect-error source outside the set
  const source: Source = 'front';
  // @ts-expect-error the kind of EventRead is closed
  const read: EventRead<string> = { kind: 'error' };
  // @ts-expect-error role on the request outside the set
  const roleOn: RoleOnRequest = 'admin';
  // @ts-expect-error visible field outside the set
  const field: VisibleField = 'comments';
  // @ts-expect-error the kind of UploadResult is closed
  const upload: UploadResult = { kind: 'failure' };
  // @ts-expect-error the upload error is closed
  const uploadError: UploadResult = { kind: 'error', error: 'full_disk' };
  assert.ok(track && manager && request && area && role && missing && source && read && roleOn && field && upload && uploadError);
});

test('CA-C6: ManagerRequest and User reject invalid combinations (typecheck)', () => {
  // @ts-expect-error a Legal person requires a task
  const noTask: LegalPerson = { id: 'x', email: 'x@empresa.test', name: 'X', role: 'legal' };
  const otherRequester: User = {
    id: 'y', email: 'y@empresa.test', name: 'Y', role: 'requester',
    // @ts-expect-error a requester cannot have area other
    area: 'other',
  };
  const base = { id: 'P-0001', type: 'nda', missing: [], applied: [] } as const;
  // @ts-expect-error completed requires assignee and track
  const completedWithoutAssignee: ManagerRequest = { ...base, status: 'completed', track: 'template' };
  // @ts-expect-error completed requires a track
  const completedWithoutTrack: ManagerRequest = { ...base, status: 'completed', assignee: 'carla' };
  // @ts-expect-error in_triage has no assignee
  const triageWithAssignee: ManagerRequest = { ...base, status: 'in_triage', assignee: 'carla' };
  // @ts-expect-error in_triage has no track
  const triageWithTrack: ManagerRequest = { ...base, status: 'in_triage', track: 'template' };
  // @ts-expect-error a request in a track requires an assignee (or null)
  const inTrackWithoutAssignee: ManagerRequest = { ...base, status: 'in_template' };
  // @ts-expect-error an Intake status is not a Manager status
  const intakeStatus: ManagerRequest = { ...base, status: 'received' };
  const inQueue: ManagerRequest = { ...base, status: 'in_template', assignee: null };
  assert.ok(noTask && otherRequester && inQueue);
  assert.ok(completedWithoutAssignee && completedWithoutTrack && triageWithAssignee && triageWithTrack && inTrackWithoutAssignee && intakeStatus);
});

test('CA-C7: the lists have no repeats, REQUEST_STATUSES are 2 + 6, and TRACK_OF and STATUS_OF are inverses', () => {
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

test('normalizeMissing removes repeats, sorts like FIELD_NAMES and returns a new array', () => {
  const entry: readonly Missing[] = ['term', 'counterparty', 'term'];
  const r = normalizeMissing(entry);
  assert.deepEqual(r, ['counterparty', 'term']);
  assert.notEqual(r, entry);
  assert.deepEqual(entry, ['term', 'counterparty', 'term']);
  assert.deepEqual(normalizeMissing([]), []);
});

test('Admin is a valid User and isAdmin tells it apart', () => {
  const admin: User = { id: 'irene', email: 'irene.blanco@empresa.test', name: 'Irene', role: 'admin' };
  const legal: User = { id: 'carla', email: 'carla.rios@empresa.test', name: 'Carla', role: 'legal', task: 'template' };
  assert.equal(isAdmin(admin), true);
  assert.equal(isAdmin(legal), false);
  assert.deepEqual([...ROLES], ['requester', 'legal', 'employee', 'admin']);
});

test('isLegal tells Legal apart by role', () => {
  const legal: User = { id: 'carla', email: 'carla.rios@empresa.test', name: 'Carla', role: 'legal', task: 'template' };
  const employee: User = { id: 'beto', email: 'beto.sosa@empresa.test', name: 'Beto', role: 'employee', area: 'other' };
  assert.equal(isLegal(legal), true);
  assert.equal(isLegal(employee), false);
});

test('CA-C6: events from the three sources reject content keys (typecheck)', () => {
  const baseIntake = { id: 'intake:1', source: 'intake', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001' } as const;
  const intake: IntakeEvent = { ...baseIntake, action: 'referred_to_triage', type: 'nda' };
  // @ts-expect-error the Intake event carries no body
  const withBody: IntakeEvent = { ...intake, body: 'x' };
  // @ts-expect-error nor subject
  const withSubject: IntakeEvent = { ...intake, subject: 'x' };
  // @ts-expect-error nor fields
  const withFields: IntakeEvent = { ...intake, fields: {} };
  // @ts-expect-error nor attachments
  const withAttachments: IntakeEvent = { ...intake, attachments: [] };
  // @ts-expect-error nor text
  const withText: IntakeEvent = { ...intake, text: 'x' };
  // @ts-expect-error nor sourceId
  const withSourceId: IntakeEvent = { ...intake, sourceId: 'x' };

  const manager: ManagerEvent = {
    id: 'manager:1', source: 'manager', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001', commandId: 'r1',
    actor: { kind: 'module', module: 'manager' }, from: null, to: 'in_triage', action: 'entered', type: 'nda',
  };
  // @ts-expect-error the Manager event carries no body
  const managerWithBody: ManagerEvent = { ...manager, body: 'x' };
  // @ts-expect-error nor attachments
  const managerWithAttachments: ManagerEvent = { ...manager, attachments: [] };

  const permissions: PermissionsEvent = {
    id: 'permissions:1', source: 'permissions', at: '2026-12-01T09:00:00.000Z', requestId: 'P-0001', user: 'laura', action: 'access_allowed',
  };
  // @ts-expect-error the permissions event carries no text
  const permissionsWithText: PermissionsEvent = { ...permissions, text: 'x' };
  // @ts-expect-error nor subject
  const permissionsWithSubject: PermissionsEvent = { ...permissions, subject: 'x' };

  assert.ok(withBody && withSubject && withFields && withAttachments && withText && withSourceId);
  assert.ok(managerWithBody && managerWithAttachments && permissionsWithText && permissionsWithSubject);
});

test('CA-C30: DocumentRepository has one current version, an internal link and results as values (typecheck)', async () => {
  const v: DocumentVersion = {
    requestId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 3, uploadedBy: 'carla', at: '2026-12-01T09:00:00.000Z', link: internalLink('P-0004', 1),
  };
  // @ts-expect-error an https:// is not an InternalLink
  const publicDir: InternalLink = 'https://example.empresa.test/doc';
  // @ts-expect-error not even inside a version
  const withHttps: DocumentVersion = { ...v, link: 'https://example.empresa.test/doc' };
  const repo: DocumentRepository = {
    uploadVersion: async () => ({ kind: 'upload', version: v }),
    current: async () => v,
    history: async () => [v],
    content: async () => new Uint8Array([1, 2, 3]),
  };
  // the current one is a single version, not a list
  const current: DocumentVersion | undefined = await repo.current('P-0004');
  assert.equal(current?.version, 1);
  const r = await repo.uploadVersion({ commandId: 'r1', requestId: 'P-0004', by: 'carla', content: new Uint8Array([1]) });
  assert.equal(r.kind, 'upload');
  const empty: UploadResult = { kind: 'error', error: 'empty_content' };
  const repeated: UploadResult = { kind: 'no_change', reason: 'repeated', version: v };
  assert.ok(publicDir && withHttps && empty && repeated);
});

test('CA-C30: internalLink builds internal:documents/<request>/v<n>', () => {
  assert.equal(internalLink('P-0001', 2), 'internal:documents/P-0001/v2');
  assert.equal(internalLink('P-0004', 10), 'internal:documents/P-0004/v10');
});

test('CA-C31: interfaces between modules return Promise and an in-memory StatusRead over SUMMARIES works', async () => {
  const read: StatusRead = {
    summary: async (id) => Object.values(SUMMARIES).find((f) => f.id === id),
  };
  const p: Promise<RequestSummary | undefined> = read.summary('P-0004');
  assert.ok(p instanceof Promise);
  assert.equal((await p)?.status, 'in_template');
  assert.equal(await read.summary('P-9999'), undefined);
  // RequestSummary.status accepts Intake and Manager statuses
  const statuses: readonly RequestStatus[] = [SUMMARIES.received.status, SUMMARIES.completed.status];
  assert.equal(statuses.length, 2);
  const source: EventSource<string> = { readSince: async () => ({ kind: 'invalid_cursor' }) };
  assert.ok(source.readSince(null) instanceof Promise);
});

test('CA-C6: every ManagerCommand requires requestId and results are unions by kind (typecheck)', () => {
  // @ts-expect-error enter requires requestId
  const enter: ManagerCommand = { type: 'enter', requestId: 'P-1', requestType: 'nda' };
  // @ts-expect-error assign_track requires requestId
  const assign: ManagerCommand = { type: 'assign_track', requestId: 'P-1', track: 'template' };
  // @ts-expect-error take requires requestId
  const take: ManagerCommand = { type: 'take', requestId: 'P-1', by: 'carla' };
  // @ts-expect-error request_data requires requestId
  const request: ManagerCommand = { type: 'request_data', requestId: 'P-1', by: 'carla', missing: [] };
  // @ts-expect-error upload_version requires requestId
  const upload: ManagerCommand = { type: 'upload_version', requestId: 'P-1', by: 'carla', sha256: 'a', bytes: 1 };
  // @ts-expect-error the command type is closed
  const other: ManagerCommand = { type: 'remove', commandId: 'r', requestId: 'P-1', by: 'carla' };
  // @ts-expect-error the kind of Decision is closed
  const kind: Decision = { kind: 'failure' };
  // @ts-expect-error the error of ManagerError is closed
  const error: ManagerError = { error: 'unknown' };
  // @ts-expect-error an error has kind error and carries its reason
  const noError: Decision = { kind: 'error' };
  assert.ok(enter && assign && take && request && upload && other && kind && error && noError);
  // a union by kind narrows without helper fields
  const describe = (d: Decision): string => (d.kind === 'applied' ? d.event.action : d.kind === 'no_change' ? d.reason : d.error);
  assert.equal(describe({ kind: 'error', error: 'not_assignee' }), 'not_assignee');
});

test('CA-C31: Manager extends EventSource<ManagerEvent> and returns Promise (typecheck)', async () => {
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
