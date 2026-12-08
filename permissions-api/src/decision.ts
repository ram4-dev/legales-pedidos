import { visibleFields, decideVisible, canAccess } from './rules.ts';
import { personById } from './people.ts';
import type { AccessQuery, FieldQuery, VisibleQuery, AccessResponse, FieldResponse, VisibleResponse, User } from '../../contract/src/index.ts';
import { LOG_NOTICE, notifyByDefault } from './query.ts';
import type { Dependencies } from './query.ts';

export const QUERY_NOTICE = 'permissions-api: internal query outside the contract';
type DecisionDeps = Pick<Dependencies, 'log' | 'notify'>;

// null or unknown user -> undefined (decides as nobody and logs user null).
const resolve = (user: string | null): User | undefined => (user === null ? undefined : personById(user));

// Decides, logs ONE listing and returns only decisions copied key by key. undefined = the 404 (logging failed).
export async function decideBatch(c: VisibleQuery, deps: DecisionDeps): Promise<VisibleResponse | undefined> {
  const u = resolve(c.user);
  const ds = decideVisible(u, c.summaries);
  try {
    await deps.log.record({ user: u?.id ?? null, action: 'listing', count: ds.length });
  } catch {
    (deps.notify ?? notifyByDefault)(LOG_NOTICE);
    return undefined;
  }
  return { kind: 'ok', visible: ds.map(({ id, role, fields }) => ({ id, role, fields: [...fields] })) };
}

// Decides, logs an access event with requestId = c.summary.id. undefined = the 404 (logging failed).
export async function decideAccess(c: AccessQuery, deps: DecisionDeps): Promise<AccessResponse | undefined> {
  const u = resolve(c.user);
  const r = canAccess(c.access, u, c.summary);
  try {
    await deps.log.record({ requestId: c.summary.id, user: u?.id ?? null, action: r === 'allowed' ? 'access_allowed' : 'access_denied' });
  } catch {
    (deps.notify ?? notifyByDefault)(LOG_NOTICE);
    return undefined;
  }
  return { kind: r };
}

// What the user sees of a request looked up by ID. No summary or no fields: access_denied and []. One event per query.
export async function decideFields(c: FieldQuery, deps: DecisionDeps): Promise<FieldResponse | undefined> {
  const u = resolve(c.user);
  const fields = c.summary === null ? [] : visibleFields(u, c.summary);
  try {
    await deps.log.record({ requestId: c.requestId, user: u?.id ?? null, action: fields.length > 0 ? 'access_allowed' : 'access_denied' });
  } catch {
    (deps.notify ?? notifyByDefault)(LOG_NOTICE);
    return undefined;
  }
  return { kind: 'ok', fields: [...fields] };
}
