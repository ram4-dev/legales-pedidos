import { EXAMPLE_EVENTS, SOURCES, STATUS_OF, cursor, cursorNumber } from '../../src/contract/index.ts';
import type { Actor, ManagerStatus, Event, ManagerEvent, Track, UserId } from '../../src/contract/index.ts';

type WithoutId<H> = H extends unknown ? Omit<H, 'id'> : never;
export type EventWithoutId = WithoutId<Event>;

const T0 = Date.parse('2026-12-07T09:00:00.000Z');   // un lunes UTC

// ISO del instante T0 más `m` minutos (m puede ser negativo).
export function atMin(m: number): string {
  return new Date(T0 + m * 60_000).toISOString();
}

// Ordena dentro de cada origen por `en` (estable: ante empate, el orden recibido) y asigna intake:1…, gestor:1…, permisos:1….
// Devuelve primero los hechos del Intake, después los del Gestor y al final los de permisos.
export function number(events: readonly EventWithoutId[]): Event[] {
  const output: Event[] = [];
  for (const source of SOURCES) {
    const fromSource = events.filter((h) => h.source === source).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    fromSource.forEach((h, k) => { output.push({ ...h, id: cursor(source, k + 1) } as Event); });
  }
  return output;
}

// --- Escena de notificaciones y auditoría: 23 hechos de 2026-12-01 ---------------------------------------------

const at1 = (minute: number): string => `2026-12-01T09:${String(minute).padStart(2, '0')}:00.000Z`;
const module = (m: 'manager' | 'triage'): Actor => ({ kind: 'module', module: m });
const user = (id: UserId): Actor => ({ kind: 'user', id });

export const mixedScene: readonly Event[] = [
  ...EXAMPLE_EVENTS,
  { id: 'intake:6', source: 'intake', at: at1(11), requestId: 'P-0004', action: 'incomplete_request', missing: ['term'] },
  {
    id: 'manager:5', source: 'manager', at: at1(12), requestId: 'P-0004', commandId: 'ready-0004',
    actor: user('carla'), from: 'in_template', to: 'ready_for_delivery', action: 'ready',
  },
  {
    id: 'manager:6', source: 'manager', at: at1(13), requestId: 'P-0004', commandId: 'complete-0004',
    actor: user('carla'), from: 'ready_for_delivery', to: 'completed', action: 'completed',
  },
  { id: 'intake:7', source: 'intake', at: at1(14), requestId: 'P-0201', action: 'request_created', channel: 'email', type: 'supplier', requester: 'martin.ruiz@empresa.test' },
  { id: 'intake:8', source: 'intake', at: at1(15), requestId: 'P-0201', action: 'referred_to_triage', type: 'supplier' },
  {
    id: 'manager:7', source: 'manager', at: at1(16), requestId: 'P-0201', commandId: 'intake:8',
    actor: module('manager'), from: null, to: 'in_triage', action: 'entered', type: 'supplier',
  },
  {
    id: 'manager:8', source: 'manager', at: at1(17), requestId: 'P-0201', commandId: 'triage-0201',
    actor: module('triage'), from: 'in_triage', to: 'in_drafting', action: 'track_assigned', track: 'drafting',
  },
  {
    id: 'manager:9', source: 'manager', at: at1(20), requestId: 'P-0201', commandId: 'take-0201',
    actor: user('julia'), from: 'in_drafting', to: 'in_drafting', action: 'taken',
  },
  {
    id: 'manager:10', source: 'manager', at: at1(21), requestId: 'P-0202', commandId: 'intake:99',
    actor: module('manager'), from: null, to: 'in_triage', action: 'entered', type: 'nda',
  },
  {
    id: 'manager:11', source: 'manager', at: at1(22), requestId: 'P-0202', commandId: 'triage-0202',
    actor: module('triage'), from: 'in_triage', to: 'in_template', action: 'track_assigned', track: 'template',
  },
  {
    id: 'manager:12', source: 'manager', at: at1(23), requestId: 'P-0202', commandId: 'take-0202',
    actor: user('carla'), from: 'in_template', to: 'in_template', action: 'taken',
  },
  { id: 'permissions:3', source: 'permissions', at: at1(11), requestId: 'P-0201', user: null, action: 'access_denied' },
];

// Los hechos más, al final, una copia de cada hecho del Gestor con el mismo pedido, requestId y `en`, pero con un id nuevo
// que sigue al último cursor del Gestor. Simula un productor que re-emite.
export function withRepeated(events: readonly Event[]): Event[] {
  let last = 0;
  for (const h of events) {
    if (h.source === 'manager') last = Math.max(last, cursorNumber('manager', h.id) ?? 0);
  }
  const copies: ManagerEvent[] = [];
  for (const h of events) {
    if (h.source === 'manager') {
      last += 1;
      copies.push({ ...h, id: cursor('manager', last) });
    }
  }
  return [...events, ...copies];
}

// --- Escena de métricas: 81 hechos a partir de una tabla de pedidos -------------------------------------------------

interface Row {
  readonly request: string;
  readonly entry: number | null;                              // minutos desde T0; null: sin hechos del Intake ni `ingresado`
  readonly incomplete?: number;                                // cantidad de `pedido_incompleto`
  readonly duplicateOf?: string;
  readonly track?: readonly [number, Track];
  readonly taken?: readonly [number, UserId];
  readonly escalated?: readonly [number, UserId];
  readonly secondTaken?: readonly [number, UserId];
  readonly completed?: readonly [number, UserId];
}

const ROWS: readonly Row[] = [
  { request: 'P-0101', entry: 0, track: [10, 'template'], taken: [20, 'carla'], completed: [60, 'carla'] },
  { request: 'P-0102', entry: 5, incomplete: 1, track: [15, 'template'], taken: [35, 'carla'], completed: [125, 'carla'] },
  { request: 'P-0103', entry: 10, duplicateOf: 'P-0101', track: [20, 'template'], taken: [50, 'pablo'], secondTaken: [55, 'carla'], completed: [190, 'pablo'] },
  { request: 'P-0104', entry: 15, track: [25, 'template'], taken: [65, 'pablo'], completed: [255, 'pablo'] },
  { request: 'P-0105', entry: 20, track: [30, 'template'], taken: [50, 'carla'], escalated: [70, 'carla'], secondTaken: [130, 'tomas'], completed: [320, 'tomas'] },
  { request: 'P-0106', entry: 25, incomplete: 2, track: [35, 'drafting'], taken: [65, 'julia'], completed: [425, 'julia'] },
  { request: 'P-0107', entry: 10080, track: [10090, 'drafting'], taken: [10180, 'julia'], completed: [10680, 'julia'] },
  { request: 'P-0108', entry: 30, track: [40, 'specialized_review'], taken: [80, 'tomas'], completed: [130, 'tomas'] },
  { request: 'P-0109', entry: 35, incomplete: 1, track: [45, 'drafting'] },
  { request: 'P-0110', entry: 40, duplicateOf: 'P-0102' },
  { request: 'P-0111', entry: null, completed: [-1440, 'carla'] },
];

function rowEvents(f: Row): EventWithoutId[] {
  const output: EventWithoutId[] = [];
  const { request } = f;
  if (f.entry !== null) {
    const entry = f.entry;
    output.push({ source: 'intake', at: atMin(entry - 10), requestId: request, action: 'request_created', channel: 'email', type: 'nda', requester: 'laura.gomez@empresa.test' });
    for (let i = 0; i < (f.incomplete ?? 0); i += 1) {
      output.push({ source: 'intake', at: atMin(entry - 8 + 2 * i), requestId: request, action: 'incomplete_request', missing: ['counterparty'] });
    }
    if (f.duplicateOf !== undefined) {
      output.push({ source: 'intake', at: atMin(entry - 5), requestId: request, action: 'possible_duplicate', candidate: f.duplicateOf, confidence: 0.9 });
    }
    output.push({ source: 'intake', at: atMin(entry - 1), requestId: request, action: 'referred_to_triage', type: 'nda' });
    output.push({
      source: 'manager', at: atMin(entry), requestId: request, commandId: `${request}-entered-1`,
      actor: module('manager'), from: null, to: 'in_triage', action: 'entered', type: 'nda',
    });
  }
  let currentTrack: Track | null = null;
  if (f.track !== undefined) {
    const [min, track] = f.track;
    currentTrack = track;
    output.push({
      source: 'manager', at: atMin(min), requestId: request, commandId: `${request}-track_assigned-1`,
      actor: module('triage'), from: 'in_triage', to: STATUS_OF[track], action: 'track_assigned', track,
    });
  }
  const take = (min: number, who: UserId, k: number): void => {
    if (currentTrack === null) return;
    const status = STATUS_OF[currentTrack];
    output.push({
      source: 'manager', at: atMin(min), requestId: request, commandId: `${request}-taken-${k}`,
      actor: user(who), from: status, to: status, action: 'taken',
    });
  };
  if (f.taken !== undefined) take(f.taken[0], f.taken[1], 1);
  if (f.escalated !== undefined && currentTrack !== null) {
    output.push({
      source: 'manager', at: atMin(f.escalated[0]), requestId: request, commandId: `${request}-escalated-1`,
      actor: user(f.escalated[1]), from: STATUS_OF[currentTrack], to: 'in_specialized_review', action: 'escalated',
    });
    currentTrack = 'specialized_review';
  }
  if (f.secondTaken !== undefined) take(f.secondTaken[0], f.secondTaken[1], 2);
  if (f.completed !== undefined) {
    const [min, who] = f.completed;
    if (currentTrack !== null) {
      output.push({
        source: 'manager', at: atMin(min - 5), requestId: request, commandId: `${request}-ready-1`,
        actor: user(who), from: STATUS_OF[currentTrack], to: 'ready_for_delivery', action: 'ready',
      });
    }
    output.push({
      source: 'manager', at: atMin(min), requestId: request, commandId: `${request}-completed-1`,
      actor: user(who), from: 'ready_for_delivery', to: 'completed', action: 'completed',
    });
  }
  return output;
}

const ACCESSES: readonly (readonly [UserId | null, 'access_allowed' | 'access_denied'])[] = [
  ['laura', 'access_allowed'], ['laura', 'access_allowed'], ['ana', 'access_allowed'], ['carla', 'access_allowed'],
  ['pablo', 'access_allowed'], ['tomas', 'access_allowed'], ['beto', 'access_denied'], [null, 'access_denied'],
];

export const metricsScene: readonly Event[] = number([
  ...ROWS.flatMap(rowEvents),
  ...ACCESSES.map(([u, action], k): EventWithoutId => ({ source: 'permissions', at: atMin(500 + k), requestId: 'P-0101', user: u, action })),
]);

// --- Escena trampa: 27 hechos que cubren todas las acciones, cada uno con claves de contenido de más ---------------

const MORE: readonly Event[] = [
  { id: 'intake:9', source: 'intake', at: at1(24), requestId: 'P-0201', action: 'message_associated', channel: 'email', requester: 'laura.gomez@empresa.test', reason: 'thread', confidence: 0.9 },
  { id: 'intake:10', source: 'intake', at: at1(25), requestId: 'P-0201', action: 'possible_duplicate', candidate: 'P-0004', confidence: 0.8 },
  {
    id: 'manager:13', source: 'manager', at: at1(26), requestId: 'P-0202', commandId: 'escalate-0202',
    actor: user('carla'), from: 'in_template', to: 'in_specialized_review', action: 'escalated',
  },
  {
    id: 'manager:14', source: 'manager', at: at1(27), requestId: 'P-0202', commandId: 'request-0202',
    actor: user('tomas'), from: 'in_specialized_review', to: 'in_specialized_review', action: 'data_requested', missing: ['term'],
  },
];

// Copia del hecho con claves de contenido y valores TRAMPA_* que el tipo prohíbe (por eso el cast).
export function withTrap(h: Event): Event {
  const trap: Record<string, unknown> = {
    ...h,
    subject: 'SUBJECT_TRAP',
    body: 'BODY_TRAP',
    fields: { counterparty: 'FIELD_TRAP' },
    attachments: [{ name: 'ATTACHMENT_TRAP.pdf' }],
    text: 'TEXT_TRAP',
    sourceId: 'SOURCEID_TRAP',
    detail: 'DETAIL_TRAP',
    extra: 'EXTRA_TRAP',
  };
  if (h.source === 'manager') trap['commandId'] = `REQ_TRAP_${h.id}`;
  if (h.source === 'intake' && h.action === 'possible_duplicate') trap['candidate'] = 'CANDIDATE_TRAP';
  return trap as unknown as Event;
}

export const trapScene: readonly Event[] = [...mixedScene, ...MORE].map(withTrap);
