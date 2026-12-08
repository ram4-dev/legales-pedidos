import type { Source, Track, UserId } from '../contract/index.ts';
import { eventKey, readNew, oneAtATime } from '../reader/index.ts';
import type { Cursors, Sources, SyncResult } from '../reader/index.ts';

export interface Overview { readonly n: number; readonly medianMs: number | null; readonly p90Ms: number | null }
export interface Ratio { readonly numerator: number; readonly denominator: number; readonly percentage: number | null }
export interface Indicators {
  readonly completedByPersonWeek: readonly { readonly user: UserId; readonly week: string; readonly completed: number }[];
  readonly cycleByTrack: Readonly<Record<Track, Overview>>;
  readonly queueByTrack: Readonly<Record<Track, Overview>>;
  readonly resolvedByTemplate: Ratio;
  readonly incompleteAtEntry: Ratio;
  readonly detectedDuplicates: number;
  readonly escalations: Ratio;
  readonly deniedAccesses: Ratio;
}
export interface Metrics { sync(): Promise<SyncResult>; compute(): Indicators }

// Lo que los hechos de hoy no permiten calcular. Los nombres son los que lista metricas/README.md.
export const PENDING: readonly { readonly indicator: string; readonly reason: string }[] = Object.freeze([
  { indicator: 'status_inquiries', reason: 'No hay un hecho de consulta: acceso_permitido no distingue por qué se leyó el estado' },
  { indicator: 'requests_outside_legal', reason: 'Solo se ven pedidos que entraron por correo o chat; lo que llega por otro lado no genera hechos' },
  { indicator: 'real_duplicate_work', reason: 'Nadie registra que dos personas trabajaron lo mismo; los duplicados detectados sí se calculan' },
  { indicator: 'rework', reason: 'version_subida no tiene número y no existe un hecho de versión devuelta' },
  { indicator: 'review_by_sampling', reason: 'No existe como hecho ni como proceso' },
  { indicator: 'template_deviations', reason: 'No existe como hecho ni como proceso' },
  { indicator: 'improper_access_incidents', reason: 'acceso_denegado es el control funcionando, no un incidente; ningún hecho califica incidentes' },
  { indicator: 'correctly_denied_accesses', reason: 'Es un resultado de los tests de la API de permisos (#22), no un hecho de ejecución' },
  { indicator: 'baseline', reason: 'Es un dato externo del circuito actual, no un cálculo sobre los hechos' },
].map((p) => Object.freeze(p)));

export function summarize(values: readonly number[]): Overview {
  const n = values.length;
  if (n === 0) return { n: 0, medianMs: null, p90Ms: null };
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(n / 2);
  const median = n % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return { n, medianMs: median, p90Ms: sorted[Math.ceil(0.9 * n) - 1] ?? null };
}

// Lunes UTC de la fecha, como YYYY-MM-DD.
function weekOf(ms: number): string {
  const d = new Date(ms);   // con argumento: no lee el reloj
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

interface Acc {
  enteredAt: number | null;
  track: Track | null;
  wentThroughTemplate: boolean;
  escalated: boolean;
  queueEntryAt: number | null;
  completedAt: number | null;
}

function ratio(numerator: number, denominator: number): Ratio {
  return { numerator, denominator, percentage: denominator === 0 ? null : numerator * 100 / denominator };
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function createMetrics(sources: Sources<Source>): Metrics {
  let cursors: Cursors<Source> = { intake: null, manager: null, permissions: null };
  const views = new Set<string>();
  const requests = new Map<string, Acc>();
  const created = new Set<string>();
  const incomplete = new Set<string>();
  let duplicates = 0;
  const queues: Record<Track, number[]> = { template: [], drafting: [], specialized_review: [] };
  const completedBy = new Map<string, Map<string, number>>();   // usuario → semana → cantidad
  let allowed = 0;
  let denied = 0;

  function acc(requestId: string): Acc {
    let a = requests.get(requestId);
    if (a === undefined) {
      a = { enteredAt: null, track: null, wentThroughTemplate: false, escalated: false, queueEntryAt: null, completedAt: null };
      requests.set(requestId, a);
    }
    return a;
  }

  const sync = oneAtATime(async (): Promise<SyncResult> => {
    const l = await readNew(sources, ['intake', 'manager', 'permissions'], cursors);
    if (l.kind !== 'ok') return l;
    let fresh = 0;

    for (const h of l.events.intake) {
      const key = eventKey(h);
      if (views.has(key)) continue;
      views.add(key);
      fresh += 1;
      if (h.action === 'request_created') created.add(h.requestId);
      else if (h.action === 'incomplete_request') incomplete.add(h.requestId);
      else if (h.action === 'possible_duplicate') duplicates += 1;
    }

    for (const h of l.events.manager) {
      const key = eventKey(h);
      if (views.has(key)) continue;
      views.add(key);
      fresh += 1;
      const ms = Date.parse(h.at);
      const a = acc(h.requestId);
      switch (h.action) {
        case 'entered':
          if (a.enteredAt === null) a.enteredAt = ms;
          break;
        case 'track_assigned':
          a.track = h.track;
          if (h.track === 'template') a.wentThroughTemplate = true;
          a.queueEntryAt = ms;
          break;
        case 'escalated':
          a.escalated = true;
          a.track = 'specialized_review';
          a.queueEntryAt = ms;
          break;
        case 'taken':
          if (a.queueEntryAt !== null && a.track !== null) {
            queues[a.track].push(ms - a.queueEntryAt);
            a.queueEntryAt = null;
          }
          break;
        case 'completed':
          if (a.completedAt === null) {
            a.completedAt = ms;
            if (h.actor.kind === 'user') {
              const weeks = completedBy.get(h.actor.id) ?? new Map<string, number>();
              const week = weekOf(ms);
              weeks.set(week, (weeks.get(week) ?? 0) + 1);
              completedBy.set(h.actor.id, weeks);
            }
          }
          break;
        case 'data_requested':
        case 'version_uploaded':
        case 'ready':
          break;
      }
    }

    for (const h of l.events.permissions) {
      const key = eventKey(h);
      if (views.has(key)) continue;
      views.add(key);
      fresh += 1;
      if (h.action === 'access_allowed') allowed += 1;
      else if (h.action === 'access_denied') denied += 1;
    }

    cursors = l.cursors;
    return { kind: 'ok', fresh };
  });

  function compute(): Indicators {
    const cycles: Record<Track, number[]> = { template: [], drafting: [], specialized_review: [] };
    let completedWithTrack = 0;
    let resolvedInTemplate = 0;
    let escalatedN = 0;
    let withTemplateN = 0;
    for (const a of requests.values()) {
      if (a.completedAt !== null && a.track !== null) {
        completedWithTrack += 1;
        if (a.track === 'template') resolvedInTemplate += 1;
        if (a.enteredAt !== null) cycles[a.track].push(a.completedAt - a.enteredAt);
      }
      if (a.escalated) escalatedN += 1;
      if (a.wentThroughTemplate || a.escalated) withTemplateN += 1;
    }
    let incompleteOnCreate = 0;
    for (const p of incomplete) if (created.has(p)) incompleteOnCreate += 1;
    const rows: { user: UserId; week: string; completed: number }[] = [];
    for (const [user, weeks] of completedBy) {
      for (const [week, completed] of weeks) rows.push({ user, week, completed });
    }
    rows.sort((a, b) => byText(a.week, b.week) || byText(a.user, b.user));
    return {
      completedByPersonWeek: rows,
      cycleByTrack: {
        template: summarize(cycles.template), drafting: summarize(cycles.drafting), specialized_review: summarize(cycles.specialized_review),
      },
      queueByTrack: {
        template: summarize(queues.template), drafting: summarize(queues.drafting), specialized_review: summarize(queues.specialized_review),
      },
      resolvedByTemplate: ratio(resolvedInTemplate, completedWithTrack),
      incompleteAtEntry: ratio(incompleteOnCreate, created.size),
      detectedDuplicates: duplicates,
      escalations: ratio(escalatedN, withTemplateN),
      deniedAccesses: ratio(denied, allowed + denied),
    };
  }

  return Object.freeze({ sync, compute });
}
