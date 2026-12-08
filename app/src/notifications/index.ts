import type { Cursor, ManagerStatus, FieldName } from '../contract/index.ts';
import { eventKey, compareEvents, readNew, oneAtATime } from '../reader/index.ts';
import type { Cursors, Sources, SyncResult } from '../reader/index.ts';

export { DATA_REQUEST, draftNotice } from './message.ts';
export type { Attachment, NoticeMessage } from './message.ts';

export type Notification = Readonly<{ eventId: Cursor; requestId: string; to: string; at: string }> & (
  // `reiterado`: el solicitante contestó el pedido de datos pero su respuesta no completó nada; se le vuelve a pedir.
  | { readonly reason: 'missing_data'; readonly status: 'incomplete'; readonly missing: readonly FieldName[]; readonly repeated?: true }
  | { readonly reason: 'taken'; readonly status: ManagerStatus }
  | { readonly reason: 'completed'; readonly status: 'completed' }
  // El mensaje repetía un pedido que ya existía: el Intake lo sumó a ese pedido, y quien lo mandó tiene que saberlo.
  | { readonly reason: 'duplicate'; readonly status?: undefined });

export type NotificationResult = SyncResult & { readonly noRecipient?: number };

export interface Notifications {
  sync(): Promise<NotificationResult>;
  inbox(): readonly Notification[];
}

interface Signup { readonly to: string; ms: number }

// Lo mínimo de un `tomado`/`completado` ya visto: sirve para notificar después a un solicitante cuya alta llega más tarde.
type SeenChange = Readonly<{ eventId: Cursor; requestId: string; at: string; ms: number }> & (
  | { readonly reason: 'taken'; readonly status: ManagerStatus }
  | { readonly reason: 'completed'; readonly status: 'completed' });

function byRecipient(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function createNotifications(sources: Sources<'intake' | 'manager'>): Notifications {
  let cursors: Cursors<'intake' | 'manager'> = { intake: null, manager: null };
  const views = new Set<string>();
  const signups = new Map<string, Signup[]>();
  const changes = new Map<string, SeenChange[]>();
  const emitted = new Set<string>();   // `${hechoId}>${para}` de los tomado/completado ya notificados
  const notifications: Notification[] = [];

  function notifyChange(c: SeenChange, to: string): boolean {
    const key = `${c.eventId}>${to}`;
    if (emitted.has(key)) return false;
    emitted.add(key);
    const base = { eventId: c.eventId, requestId: c.requestId, to, at: c.at } as const;
    notifications.push(Object.freeze(
      c.reason === 'taken' ? { ...base, reason: 'taken', status: c.status } as const : { ...base, reason: 'completed', status: 'completed' } as const,
    ));
    return true;
  }

  function addSignup(requestId: string, to: string, at: string): void {
    const ms = Date.parse(at);
    const list = signups.get(requestId) ?? [];
    const previous = list.find((a) => a.to === to);
    if (previous === undefined) list.push({ to, ms });
    else if (ms < previous.ms) previous.ms = ms;
    else return;
    signups.set(requestId, list);
    // los cambios del Gestor ya vistos con `en` posterior o igual al alta le llegan ahora (los que ya recibió no se repiten)
    for (const c of changes.get(requestId) ?? []) if (c.ms >= ms) notifyChange(c, to);
  }

  const sync = oneAtATime(async (): Promise<NotificationResult> => {
    const l = await readNew(sources, ['intake', 'manager'], cursors);
    if (l.kind !== 'ok') return l;
    let fresh = 0;
    let noRecipient = 0;

    for (const h of l.events.intake) {
      const key = eventKey(h);
      if (views.has(key)) continue;
      views.add(key);
      fresh += 1;
      if (h.action === 'request_created' || h.action === 'requester_added') {
        addSignup(h.requestId, h.requester, h.at);
      } else if (h.action === 'message_associated' && h.reason === 'duplicate') {
        notifications.push(Object.freeze({ eventId: h.id, requestId: h.requestId, to: h.requester, at: h.at, reason: 'duplicate' } as const));
      } else if (h.action === 'incomplete_request') {
        const recipients = signups.get(h.requestId) ?? [];
        if (recipients.length === 0) noRecipient += 1;
        for (const a of recipients) {
          notifications.push(Object.freeze({
            eventId: h.id, requestId: h.requestId, to: a.to, at: h.at,
            reason: 'missing_data', status: 'incomplete', missing: Object.freeze([...h.missing]),
          } as const));
        }
      }
    }

    for (const h of l.events.manager) {
      const key = eventKey(h);
      if (views.has(key)) continue;
      views.add(key);
      fresh += 1;
      if (h.action !== 'taken' && h.action !== 'completed') continue;
      const base = { eventId: h.id, requestId: h.requestId, at: h.at, ms: Date.parse(h.at) } as const;
      const c: SeenChange = h.action === 'taken' ? { ...base, reason: 'taken', status: h.to } : { ...base, reason: 'completed', status: 'completed' };
      const list = changes.get(h.requestId) ?? [];
      list.push(c);
      changes.set(h.requestId, list);
      const recipients = (signups.get(h.requestId) ?? []).filter((a) => a.ms <= c.ms);
      if (recipients.length === 0) noRecipient += 1;
      for (const a of recipients) notifyChange(c, a.to);
    }

    cursors = l.cursors;
    notifications.sort((a, b) => compareEvents({ at: a.at, id: a.eventId }, { at: b.at, id: b.eventId }) || byRecipient(a.to, b.to));
    return noRecipient > 0 ? { kind: 'ok', fresh, noRecipient } : { kind: 'ok', fresh };
  });

  return Object.freeze({
    sync,
    inbox: (): readonly Notification[] => Object.freeze([...notifications]),
  });
}
