import { createHash } from 'node:crypto';
import { STATUS_OF, cursor, decide, internalLink, cursorNumber } from '../contract/index.ts';
import type {
  ManagerCommand, Decision, Manager, ManagerEvent, EventRead, ManagerRequest, DocumentRepository, UploadResult,
  Track, User, UserId, DocumentVersion,
} from '../contract/index.ts';

export interface ManagerInMemory extends Manager {
  request(id: string): Promise<ManagerRequest | undefined>;
  requests(): Promise<readonly ManagerRequest[]>;            // en orden de ingreso
}
// usuario: busca en la copia del registro de personas de la API de permisos (quién es de Legales y con qué tarea).
export interface ManagerOptions { readonly now?: () => string; readonly user: (id: UserId) => User | undefined }

const realNow = (): string => new Date().toISOString();

export function createManagerInMemory(o: ManagerOptions): ManagerInMemory {
  const now = o.now ?? realNow;
  const user = o.user;
  const requests = new Map<string, ManagerRequest>();
  const events: ManagerEvent[] = [];
  return {
    async run(c: ManagerCommand): Promise<Decision> {
      const d = decide(requests.get(c.requestId), c, { now: now(), user });
      if (d.kind === 'applied') {
        requests.set(d.request.id, d.request);
        events.push(Object.freeze({ id: cursor('manager', events.length + 1), ...d.event }));
      }
      return d;
    },
    async queue(track: Track): Promise<readonly ManagerRequest[]> {
      return [...requests.values()].filter((p) => p.status === STATUS_OF[track] && 'assignee' in p && p.assignee === null);
    },
    async readSince(since): Promise<EventRead<ManagerEvent>> {
      const n = since === null ? 0 : cursorNumber('manager', since);
      if (n === undefined || n > events.length) return { kind: 'invalid_cursor' };
      const fresh = events.slice(n);
      return { kind: 'ok', events: fresh, cursor: fresh.at(-1)?.id ?? since };
    },
    async request(id) { return requests.get(id); },
    async requests() { return [...requests.values()]; },
  };
}

export function createRepositoryInMemory(o: { readonly now?: () => string } = {}): DocumentRepository {
  const now = o.now ?? realNow;
  const versions = new Map<string, DocumentVersion[]>();
  const bytes = new Map<string, Uint8Array>();
  // Clave pedidoId + requestId: el requestId se revisa por pedido, igual que en el Gestor.
  const used = new Map<string, { readonly sha256: string; readonly version: DocumentVersion }>();
  const keyOf = (requestId: string, commandId: string): string => JSON.stringify([requestId, commandId]);
  return {
    async uploadVersion({ commandId, requestId, by, content }): Promise<UploadResult> {
      if (content.length === 0) return { kind: 'error', error: 'empty_content' };
      const sha256 = createHash('sha256').update(content).digest('hex');
      const previous = used.get(keyOf(requestId, commandId));
      if (previous !== undefined) {
        return previous.sha256 === sha256
          ? { kind: 'no_change', reason: 'repeated', version: previous.version }
          : { kind: 'error', error: 'command_id_reused' };
      }
      const list = versions.get(requestId) ?? [];
      const n = list.length + 1;
      const version: DocumentVersion = {
        requestId, version: n, sha256, bytes: content.length, uploadedBy: by, at: now(), link: internalLink(requestId, n),
      };
      versions.set(requestId, [...list, version]);
      bytes.set(`${requestId}/${n}`, Uint8Array.from(content));
      used.set(keyOf(requestId, commandId), { sha256, version });
      return { kind: 'upload', version };
    },
    async current(requestId) { return versions.get(requestId)?.at(-1); },
    async history(requestId) { return [...(versions.get(requestId) ?? [])]; },
    async content(requestId, version) {
      const b = bytes.get(`${requestId}/${version}`);
      return b === undefined ? undefined : Uint8Array.from(b);
    },
  };
}
