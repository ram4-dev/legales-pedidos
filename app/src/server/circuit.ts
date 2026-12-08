import { createManagerInMemory, createRepositoryInMemory } from '../manager/memory.ts';
import { createMockLog } from '../manager/query.ts';
import { createAudit } from '../audit/index.ts';
import type { AuditEntry } from '../audit/index.ts';
import { createMetrics } from '../metrics/index.ts';
import type { Indicators } from '../metrics/index.ts';
import { createNotifications, draftNotice } from '../notifications/index.ts';
import type { Attachment, NoticeMessage, Notification } from '../notifications/index.ts';
import type { SyncResult } from '../reader/index.ts';
import { triageCommands } from '../triage/triage.ts';
import { dispatchCommands } from '../dispatch/dispatch.ts';
import { isAdmin, isLegal } from '../contract/index.ts';
import type {
  VisibleField, Cursor, PermissionsDecider, ManagerError, RequestStatus, Missing, RequestSummary, EventSource, PermissionsEvent, RequestType, User, UserId,
} from '../contract/index.ts';
import { createHash } from 'node:crypto';
import { openStore } from '../intake/store.ts';
import type { IncomingMessage } from '../intake/types.ts';
import { toAttachment } from '../intake/readers/attachment.ts';
import { attachmentBytes, readDemoFile, readAllDemo, listDemo } from './demo.ts';
import { attachmentNames } from './summary.ts';
import { createClock } from './clock.ts';
import { createMirror } from './permissions-mirror.ts';
import type { Directory } from './directory.ts';
import { queryStatus, queryRequest } from './query.ts';
import type { QueryDeps, VisibleStatus, VisibleRequest } from './query.ts';

export type SimulatedChannel = 'email' | 'chat';
export interface SimulatedFile { readonly name: string; readonly mimeType: string; readonly content: Uint8Array }
export interface SimulatedMessage {
  readonly channel: SimulatedChannel; readonly subject?: string; readonly body: string; readonly repliesTo?: string; readonly files?: readonly SimulatedFile[];
}
export type SendingResult =
  | { readonly kind: 'processed'; readonly requestId: string; readonly message: string }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'error'; readonly error: 'empty_body' };
// `replied` only on missing_data: the requester already answered or the request no longer waits for data.
// `channel`: the requester's thread where the reply goes out. `attachment` only on completed: the delivered version.
export type NoticeWithText = Notification & NoticeMessage & {
  readonly channel: SimulatedChannel; readonly replied?: boolean; readonly attachment?: Attachment & { readonly version: number };
};
export interface Delivery { readonly name: string; readonly content: Uint8Array }
const deliveryName = (requestId: string, version: number): string => `${requestId}-v${version}`;

export interface Sent { readonly message: string; readonly channel: SimulatedChannel; readonly requestId: string; readonly at: string }

export interface DemoFile { readonly file: string; readonly channel: SimulatedChannel; readonly testCase: string }
export interface Download { readonly name: string; readonly content: Uint8Array }
export type DemoResult =
  | { readonly kind: 'ok'; readonly processed: number; readonly repeated: number; readonly errors: number }
  | { readonly kind: 'not_found' };

// No `take`: Dispatch makes the assignment, not the Legal person.
export type LegalAction = 'escalate' | 'mark_ready' | 'complete';
export interface ActionRequest { readonly commandId: string; readonly type: LegalAction; readonly requestId: string }
export interface VersionRequest { readonly commandId: string; readonly requestId: string; readonly content: Uint8Array }
export type ActionResult =
  | { readonly kind: 'applied'; readonly version?: number }
  | { readonly kind: 'no_change' }
  | ({ readonly kind: 'error' } & ManagerError)
  | { readonly kind: 'error'; readonly error: 'empty_content' | 'too_large' | 'command_id_reused' | 'no_version' }
  | { readonly kind: 'not_found' };
export interface RequestRow {
  readonly id: string; readonly type: RequestType;
  readonly status?: RequestStatus; readonly assignee?: UserId | null; readonly missing?: readonly Missing[];   // as the permissions API decides, never content
}
// No queues: each person sees what is assigned to them and the requests waiting for data.
export interface Board { readonly incomplete: readonly RequestRow[]; readonly mine: readonly RequestRow[] }
export const VERSION_CAP = 1024 * 1024;   // decoded bytes

export interface Circuit {
  status(user: UserId | null, id: string): Promise<VisibleStatus | undefined>;   // GET /requests/{id}/status
  request(user: UserId | null, id: string): Promise<VisibleRequest | undefined>;   // GET /requests/{id}
  receive(by: User, m: SimulatedMessage): Promise<SendingResult>;
  sent(by: User): Promise<readonly Sent[]>;
  demoFiles(): Promise<readonly DemoFile[]>;
  loadDemo(file?: string): Promise<DemoResult>;
  myRequests(u: User): Promise<readonly string[]>;
  action(by: User, p: ActionRequest): Promise<ActionResult>;
  uploadVersion(by: User, p: VersionRequest): Promise<ActionResult>;
  board(u: User): Promise<Board | undefined>;
  notifications(u: User): Promise<readonly NoticeWithText[]>;
  delivery(u: User, requestId: string): Promise<Delivery | undefined>;
  sentText(u: User, message: string): Promise<string | undefined>;
  attachment(u: User, requestId: string, index: number): Promise<Download | undefined>;
  audit(u: User, requestId?: string): Promise<readonly AuditEntry[] | undefined>;
  metrics(u: User): Promise<Indicators | undefined>;
}
export interface CircuitOptions {
  readonly clock?: () => string; readonly demoInbox: string; readonly permissions: EventSource<PermissionsEvent>; readonly decider: PermissionsDecider;
  readonly people: Directory;   // copy of the permissions API registry: who is in Legal and with which task
}

// The text stays in the sender's simulated mailbox: only `sentText` returns it, and only to that person.
interface Recorded {
  readonly sourceId: string; readonly sender: string; readonly channel: SimulatedChannel; readonly requestId: string; readonly at: string;
  readonly subject?: string; readonly body: string; readonly attachmentNames: readonly string[];
}

interface Candidate { readonly summary: RequestSummary; readonly type: RequestType }
const row = (c: Candidate, fields: readonly VisibleField[]): RequestRow => ({
  id: c.summary.id, type: c.type,
  ...(fields.includes('status') ? { status: c.summary.status } : {}),
  ...(fields.includes('assignee') ? { assignee: c.summary.assignee } : {}),
  ...(fields.includes('missing') ? { missing: c.summary.missing } : {}),
});

export function createCircuit(o: CircuitOptions): Circuit {
  const clock = o.clock ?? createClock();
  const store = openStore(':memory:');
  const manager = createManagerInMemory({ now: clock, user: (id) => o.people.person(id) });
  const repo = createRepositoryInMemory({ now: clock });
  // Requests are queried from the Manager. The Intake hands it every request it creates or changes and only gives out its events.
  const query = createMockLog(manager, repo);
  const deliver = query.receive;
  const mirror = createMirror(o.permissions);
  const sources = { intake: store, manager, permissions: mirror.source };
  const legalNotices = createNotifications({ intake: store, manager });
  const audit = createAudit(sources);
  const indicators = createMetrics(sources);
  const synced = (r: SyncResult): void => { if (r.kind !== 'ok') throw new Error('invalid_cursor'); };
  const messages = new Map<string, Recorded>();
  const files = new Map<string, Uint8Array>();   // attachment bytes, by SHA-256
  const repetitions: Notification[] = [];         // replies to a data request that completed nothing
  let counter = 0;
  let cursorIntake: Cursor | null = null;

  // A promise chain: each operation runs after the previous one; a rejection does not break the chain.
  // Only local work runs inside: nothing waits on another service while holding the queue.
  let queue: Promise<unknown> = Promise.resolve();
  function inSeries<T>(f: () => Promise<T>): Promise<T> {
    const r = queue.then(f);
    queue = r.catch(() => undefined);
    return r;
  }

  async function pump(): Promise<void> {
    const l = await store.readSince(cursorIntake);
    if (l.kind !== 'ok') throw new Error('invalid_cursor');
    for (const h of l.events) {
      for (const c of triageCommands(h)) await manager.run(c);
    }
    cursorIntake = l.cursor;
    await dispatch();
  }

  // The thread where the reply to the requester goes out: their last message on that request or, if unknown, the request's last one.
  async function threadChannel(requestId: string, to: string): Promise<SimulatedChannel> {
    const own = [...messages.values()].filter((m) => m.requestId === requestId && m.sender === to).at(-1);
    if (own !== undefined) return own.channel;
    const last = (await query.request(requestId))?.lastMessage;
    return last !== undefined && last.startsWith('chat:') ? 'chat' : 'email';
  }

  // Assigns someone to whatever sits in a track with no assignee: what Triage routed and what was escalated.
  async function dispatch(): Promise<void> {
    for (const c of dispatchCommands(await manager.requests(), o.people.list())) await manager.run(c);
  }

  async function summaryById(id: string): Promise<RequestSummary | undefined> {
    return (await query.request(id))?.summary;
  }

  // Each read takes the queue and releases it; the question to permissions goes outside.
  const reads: QueryDeps = {
    read: { summary: (id) => inSeries(() => summaryById(id)) },
    content: { detail: (id) => inSeries(() => query.detail(id)) },
    decider: o.decider,
  };

  return {
    status: (user, id) => queryStatus(id, user, reads),
    request: (user, id) => queryRequest(id, user, reads),
    receive: (by, m) => inSeries(async (): Promise<SendingResult> => {
      if (by.role === 'admin') return { kind: 'not_found' };
      if (m.body.trim() === '') return { kind: 'error', error: 'empty_body' };
      let thread: string[] = [];
      if (m.repliesTo !== undefined) {
        const previous = messages.get(m.repliesTo);
        if (previous === undefined || previous.sender !== by.email.toLowerCase()) return { kind: 'not_found' };
        thread = [previous.sourceId];
      }
      const before = m.repliesTo === undefined ? undefined : await summaryById(messages.get(m.repliesTo)?.requestId ?? '');
      const n = ++counter;
      const sourceId = m.channel === 'email' ? `sim-${n}@empresa.test` : `chat:sim-${n}`;
      const at = clock();
      const fromFiles = (m.files ?? []).map((a) => toAttachment(a.name, a.mimeType, a.content));
      const incoming: IncomingMessage = {
        channel: m.channel, sourceId, sourceThread: thread, sender: by.email.toLowerCase(), receivedAt: at,
        ...(m.channel === 'email' && m.subject !== undefined && m.subject.trim() !== '' ? { subject: m.subject } : {}),
        body: m.body, attachments: fromFiles,
      };
      for (const [i, a] of fromFiles.entries()) { const b = m.files?.[i]?.content; if (b !== undefined) files.set(a.sha256, b); }
      const r = store.processNew({ messages: [incoming] }, deliver)[0];
      if (r === undefined || r.kind !== 'processed') throw new Error('unprocessed_message');
      await pump();
      const message = `m-${messages.size + 1}`;
      messages.set(message, {
        sourceId, sender: incoming.sender, channel: m.channel, requestId: r.requestId, at,
        ...(incoming.subject === undefined ? {} : { subject: incoming.subject }), body: m.body, attachmentNames: attachmentNames(incoming),
      });
      // They answered a data request and completed nothing: Legal asks again for what is missing, in the same thread.
      const after = await summaryById(r.requestId);
      if (before !== undefined && before.id === r.requestId && before.status === 'incomplete' && after?.status === 'incomplete'
        && after.missing.join() === before.missing.join()) {
        repetitions.push(Object.freeze({
          eventId: `circuit:${n}`, requestId: r.requestId, to: incoming.sender, at,
          reason: 'missing_data', status: 'incomplete', missing: Object.freeze([...after.missing]), repeated: true,
        } as const));
      }
      return { kind: 'processed', requestId: r.requestId, message };
    }),
    sent: (by) => inSeries(async () =>
      [...messages].filter(([, r]) => r.sender === by.email.toLowerCase())
        .map(([message, r]): Sent => ({ message, channel: r.channel, requestId: r.requestId, at: r.at }))),
    action: (by, p) => inSeries(async (): Promise<ActionResult> => {
      if (!isLegal(by)) return { kind: 'not_found' };
      // What is delivered is the current version: with no document there is nothing to deliver.
      if (p.type === 'mark_ready' && (await repo.current(p.requestId)) === undefined) {
        const g = await manager.request(p.requestId);
        if (g !== undefined && 'assignee' in g && g.assignee === by.id) return { kind: 'error', error: 'no_version' };
      }
      const d = await manager.run({ commandId: p.commandId, requestId: p.requestId, type: p.type, by: by.id });
      if (d.kind === 'applied') { await dispatch(); return { kind: 'applied' }; }
      if (d.kind === 'no_change') return { kind: 'no_change' };
      const { kind: _, ...detail } = d;
      return { kind: 'error', ...detail };
    }),
    uploadVersion: (by, p) => inSeries(async (): Promise<ActionResult> => {
      if (!isLegal(by)) return { kind: 'not_found' };
      if (p.content.length === 0) return { kind: 'error', error: 'empty_content' };
      if (p.content.length > VERSION_CAP) return { kind: 'error', error: 'too_large' };
      const d = await manager.run({
        type: 'upload_version', commandId: p.commandId, requestId: p.requestId, by: by.id,
        sha256: createHash('sha256').update(p.content).digest('hex'), bytes: p.content.length,
      });
      if (d.kind === 'no_change') return { kind: 'no_change' };
      if (d.kind === 'error') { const { kind: _, ...detail } = d; return { kind: 'error', ...detail }; }
      const r = await repo.uploadVersion({ commandId: p.commandId, requestId: p.requestId, by: by.id, content: p.content });
      if (r.kind === 'upload') return { kind: 'applied', version: r.version.version };
      if (r.kind === 'no_change') return { kind: 'no_change' };
      return { kind: 'error', error: r.error };
    }),
    // A snapshot inside the queue, then the queue is released and only then permissions is asked.
    board: async (u): Promise<Board | undefined> => {
      if (!isLegal(u)) return undefined;
      const snapshot = await inSeries(async () => {
        const all = await query.requests();
        const incomplete: Candidate[] = all.filter((p) => !p.referred && p.summary.status === 'incomplete');
        const byId = new Map(all.map((p) => [p.id, p]));
        // In the order the Manager received them.
        const mine: Candidate[] = (await manager.requests()).filter((g) => 'assignee' in g && g.assignee === u.id)
          .flatMap((g) => { const p = byId.get(g.id); return p === undefined ? [] : [p]; });
        return { incomplete, mine };
      });
      const ds = await o.decider.visible(u.id, [...snapshot.incomplete, ...snapshot.mine].map((c) => c.summary));
      const fields = new Map(ds.map(({ id, fields }) => [id, fields]));
      const rows = (cs: readonly Candidate[]): RequestRow[] => cs.flatMap((c) => { const k = fields.get(c.summary.id); return k === undefined ? [] : [row(c, k)]; });
      return { incomplete: rows(snapshot.incomplete), mine: rows(snapshot.mine) };
    },
    notifications: (u) => inSeries(async () => {
      synced(await legalNotices.sync());
      const email = u.email.toLowerCase();
      const all = [...legalNotices.inbox(), ...repetitions].sort((a, b) => a.at.localeCompare(b.at));   // stable: same date keeps the outbox order
      const own = isAdmin(u) ? all : all.filter((n) => n.to === email);
      // A data request counts as replied if a later one went to the same request and recipient, or if nothing is missing anymore.
      const missingNow = new Map<string, boolean>();
      for (const n of own) {
        if (n.reason !== 'missing_data' || missingNow.has(n.requestId)) continue;
        missingNow.set(n.requestId, ((await summaryById(n.requestId))?.missing.length ?? 0) > 0);
      }
      const last = new Map<string, number>();
      own.forEach((n, i) => { if (n.reason === 'missing_data') last.set(`${n.requestId}>${n.to}`, i); });
      // With the text the requester receives: an email or chat, never a form.
      const notices: NoticeWithText[] = [];
      for (const [i, n] of own.entries()) {
        const channel = await threadChannel(n.requestId, n.to);
        if (n.reason === 'missing_data') {
          notices.push({ ...n, ...draftNotice(n), channel, replied: last.get(`${n.requestId}>${n.to}`) !== i || missingNow.get(n.requestId) !== true });
        } else if (n.reason === 'completed') {
          // The «completed» reply carries the current version as an attachment.
          const v = await repo.current(n.requestId);
          const attachment = v === undefined ? undefined : { name: deliveryName(n.requestId, v.version), bytes: v.bytes, version: v.version };
          notices.push(attachment === undefined ? { ...n, ...draftNotice(n), channel } : { ...n, ...draftNotice(n, attachment), channel, attachment });
        } else notices.push({ ...n, ...draftNotice(n), channel });
      }
      return notices;
    }),
    // First the HTTP to permissions, outside the queue; then, inside the queue, the local work.
    audit: async (u, requestId) => {
      if (!isAdmin(u)) return undefined;
      await mirror.update();
      return inSeries(async () => {
        synced(await audit.sync());
        return audit.entries(requestId === undefined ? undefined : { requestId });
      });
    },
    metrics: async (u) => {
      if (!isAdmin(u)) return undefined;
      await mirror.update();
      return inSeries(async () => {
        synced(await indicators.sync());
        return indicators.compute();
      });
    },
    demoFiles: () => inSeries(() => listDemo(o.demoInbox)),
    loadDemo: (file) => inSeries(async (): Promise<DemoResult> => {
      if (file !== undefined && !(await listDemo(o.demoInbox)).some((a) => a.file === file)) return { kind: 'not_found' };
      const { messages: incoming, errors } = file === undefined ? await readAllDemo(o.demoInbox) : await readDemoFile(o.demoInbox, file);
      const results = store.processNew({ messages: incoming, errors }, deliver);
      let processed = 0;
      let repeated = 0;
      for (const r of results) {
        if (r.kind === 'already_processed') { repeated++; continue; }
        if (r.kind !== 'processed') continue;
        processed++;
        const m = incoming.find((e) => e.sourceId === r.sourceId);
        if (m === undefined) continue;
        messages.set(`m-${messages.size + 1}`, {
          sourceId: m.sourceId, sender: m.sender, channel: m.channel, requestId: r.requestId, at: m.receivedAt,
          ...(m.subject === undefined ? {} : { subject: m.subject }), body: m.body, attachmentNames: attachmentNames(m),
        });
      }
      const list = file === undefined ? (await listDemo(o.demoInbox)).map((a) => a.file) : [file];
      for (const [sha, b] of await attachmentBytes(o.demoInbox, list)) files.set(sha, b);
      await pump();
      return { kind: 'ok', processed, repeated, errors: errors.length };
    }),
    // The message as it stayed in the sender's mailbox: «Asunto:» (subject) and «Adjuntos:» (attachments) headers, a blank line and the text.
    // The header names stay in Spanish: the front parses them. This is not the request content (that still belongs to whoever took it): it is what that person wrote.
    sentText: (u, message) => inSeries(async () => {
      const r = messages.get(message);
      if (r === undefined || r.sender !== u.email.toLowerCase()) return undefined;
      const headings = [...(r.subject === undefined ? [] : [`Asunto: ${r.subject}`]), ...(r.attachmentNames.length === 0 ? [] : [`Adjuntos: ${r.attachmentNames.join(', ')}`])];
      return `${headings.join('\n')}\n\n${r.body}`;
    }),
    // An attachment of the request, only if the permissions API allows it: the snapshot (summary and bytes) comes from a single turn of the queue.
    attachment: async (u, requestId, index): Promise<Download | undefined> => {
      const snapshot = await inSeries(async () => {
        const p = await query.request(requestId);
        if (p === undefined) return undefined;
        const a = await query.attachment(requestId, index);
        const content = a === undefined ? undefined : files.get(a.sha256);
        const download: Download | undefined = a === undefined || content === undefined ? undefined : { name: a.name, content };
        return { summary: p.summary, download };
      });
      if (snapshot === undefined) return undefined;
      return (await o.decider.access('attachment', u.id, snapshot.summary)) === 'allowed' ? snapshot.download : undefined;
    },
    // Only if the permissions API allows it, and only the delivered version: the same file that arrived as an attachment.
    delivery: async (u, requestId): Promise<Delivery | undefined> => {
      const snapshot = await inSeries(async () => {
        const summary = (await query.request(requestId))?.summary;
        if (summary === undefined) return undefined;
        const v = await repo.current(requestId);
        const content = v === undefined ? undefined : await repo.content(requestId, v.version);
        const delivery: Delivery | undefined = v === undefined || content === undefined ? undefined : { name: deliveryName(requestId, v.version), content };
        return { summary, delivery };
      });
      if (snapshot === undefined) return undefined;
      return (await o.decider.access('delivery', u.id, snapshot.summary)) === 'allowed' ? snapshot.delivery : undefined;
    },
    myRequests: async (u) => {
      const summaries = await inSeries(async () => {
        return (await query.requests()).map((p) => p.summary);
      });
      const ds = await o.decider.visible(u.id, summaries);
      return ds.filter((d) => d.role === 'requester').map((d) => d.id).sort();
    },
  };
}
