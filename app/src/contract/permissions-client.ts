import { SIGNATURE_HEADER, ACCESS_PATH, FIELDS_PATH, PEOPLE_PATH, VISIBLE_PATH, signWithBody, signRequest, permissionsEventRead, accessResponse, fieldResponse, peopleResponse, visibleResponse, eventsPath } from '../../../contract/src/index.ts';
import type { Access, VisibleField, VisibleDecision, RequestSummary, EventSource, PermissionsEvent, AccessResult, User, UserId } from '../../../contract/src/index.ts';

// El cliente de app hacia la API de permisos: llamadas firmadas, y lo que hace app cuando permisos falla (negar).
export const MAX_TIME_MS = 2000;                   // por llamada, cuerpo incluido
export const DECIDER_NOTICE = 'app: permissions did not decide, denying';  // una línea por consulta negada por falla
export const INTERNAL_FAILURES = ['no_response', 'timed_out', 'rejected', 'outside_contract'] as const;
export type InternalFailure = (typeof INTERNAL_FAILURES)[number];
export type Call = { readonly kind: 'ok'; readonly body: unknown } | { readonly kind: 'failure'; readonly failure: InternalFailure };
export interface InternalDestination { readonly url: string; readonly secret: string; readonly timeMs?: number }   // url = origen; una barra final es tolerada (la ruta se resuelve con new URL), un path base no

const isTime = (e: unknown) => typeof e === 'object' && e !== null && 'name' in e && e.name === 'TimeoutError';

// Nunca rechaza. El resultado de falla lleva solo la FallaInterna: ni el error, ni la URL, ni el secreto, ni la firma.
export async function callInternal(d: InternalDestination, path: string, body?: unknown): Promise<Call> {
  const signal = AbortSignal.timeout(d.timeMs ?? MAX_TIME_MS);
  let u: URL;
  try {
    u = new URL(path, d.url);
  } catch {
    return { kind: 'failure', failure: 'no_response' };
  }
  let signature: string;
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    // Se firma lo que viaja (href sin origen ni fragmento), no la ruta pedida: new URL normaliza .. y un ? final sobrevive en href pero no en search
    const travels = new URL(u);
    travels.hash = '';
    const inLine = travels.href.slice(travels.origin.length);
    if (body === undefined) {
      signature = await signRequest(d.secret, 'GET', inLine);
    } else {
      bytes = new TextEncoder().encode(JSON.stringify(body));   // una sola vez: lo firmado es lo que viaja
      signature = await signWithBody(d.secret, 'POST', inLine, bytes);
    }
  } catch {
    return { kind: 'failure', failure: 'rejected' };
  }
  let r: Response;
  try {
    r = bytes === undefined
      ? await fetch(u, { method: 'GET', headers: { [SIGNATURE_HEADER]: signature }, redirect: 'error', signal: signal })
      : await fetch(u, { method: 'POST', headers: { [SIGNATURE_HEADER]: signature, 'content-type': 'application/json' }, body: bytes, redirect: 'error', signal: signal });
  } catch (e) {
    return { kind: 'failure', failure: isTime(e) ? 'timed_out' : 'no_response' };
  }
  if (r.status !== 200) {
    try { await r.body?.cancel(); } catch { /* el cuerpo descartado no importa */ }
    return { kind: 'failure', failure: 'rejected' };
  }
  let t: string;
  try {
    t = await r.text();
  } catch (e) {
    return { kind: 'failure', failure: isTime(e) ? 'timed_out' : 'no_response' };
  }
  try {
    return { kind: 'ok', body: JSON.parse(t) as unknown };
  } catch {
    return { kind: 'failure', failure: 'outside_contract' };
  }
}

export function httpEventSource(d: InternalDestination): EventSource<PermissionsEvent> {
  return {
    readSince: async (since) => {
      const l = await callInternal(d, eventsPath(since));
      if (l.kind === 'failure') throw new Error(`permissions: ${l.failure}`);
      const v = permissionsEventRead(l.body);
      if (v === undefined) throw new Error('permissions: outside_contract');
      return v;
    },
  };
}

// El puerto que usa app. Nunca rechaza: falla o fuera de contrato = negar.
export interface PermissionsDecider {
  visible(user: UserId | null, summaries: readonly RequestSummary[]): Promise<readonly VisibleDecision[]>;   // falla -> []
  access(a: Access, user: UserId | null, summary: RequestSummary): Promise<AccessResult>;                // falla -> 'denegado'
  fields(user: UserId | null, requestId: string, summary: RequestSummary | undefined): Promise<readonly VisibleField[]>;   // falla -> []
}

export function httpDecider(d: InternalDestination, notify: (line: string) => void = () => undefined): PermissionsDecider {
  // La ficha viaja clave por clave: nada que no sea de FichaEstado sale de app.
  const copy = (f: RequestSummary): RequestSummary => ({ id: f.id, status: f.status, assignee: f.assignee, missing: [...f.missing], requesters: [...f.requesters] });
  return {
    visible: async (user, summaries) => {
      const l = await callInternal(d, VISIBLE_PATH, { user, summaries: summaries.map(copy) });
      const v = l.kind === 'ok' ? visibleResponse(l.body, summaries) : undefined;
      if (v === undefined) { notify(DECIDER_NOTICE); return []; }
      return v.visible;
    },
    access: async (access, user, summary) => {
      const l = await callInternal(d, ACCESS_PATH, { access, user, summary: copy(summary) });
      const v = l.kind === 'ok' ? accessResponse(l.body) : undefined;
      if (v === undefined) { notify(DECIDER_NOTICE); return 'denied'; }
      return v.kind;
    },
    fields: async (user, requestId, summary) => {
      const l = await callInternal(d, FIELDS_PATH, { user, requestId, summary: summary === undefined ? null : copy(summary) });
      const v = l.kind === 'ok' ? fieldResponse(l.body) : undefined;
      if (v === undefined) { notify(DECIDER_NOTICE); return []; }
      return v.fields;
    },
  };
}

// El registro de personas de la API de permisos. Rechaza si permisos falla o responde fuera de contrato.
export async function readPeople(d: InternalDestination): Promise<readonly User[]> {
  const l = await callInternal(d, PEOPLE_PATH);
  if (l.kind === 'failure') throw new Error(`permissions: ${l.failure}`);
  const v = peopleResponse(l.body);
  if (v === undefined) throw new Error('permissions: outside_contract');
  return v.people;
}
