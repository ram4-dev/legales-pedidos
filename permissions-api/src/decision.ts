import { visibleFields, decideVisible, canAccess } from './rules.ts';
import { personById } from './people.ts';
import type { AccessQuery, FieldQuery, VisibleQuery, AccessResponse, FieldResponse, VisibleResponse, User } from '../../contract/src/index.ts';
import { LOG_NOTICE, notifyByDefault } from './query.ts';
import type { Dependencies } from './query.ts';

export const QUERY_NOTICE = 'permissions-api: internal query outside the contract';
type DecisionDeps = Pick<Dependencies, 'log' | 'notify'>;

// usuario null o desconocido -> undefined (decide como nadie y registra usuario null).
const resolve = (user: string | null): User | undefined => (user === null ? undefined : personById(user));

// Decide, registra UN listado y responde solo decisiones copiadas clave por clave. undefined = el 404 (falló el registro).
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

// Decide, registra un hecho de acceso con pedidoId = c.ficha.id. undefined = el 404 (falló el registro).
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

// Qué ve el usuario de un pedido consultado por ID. Sin ficha o sin campos: acceso_denegado y []. Un hecho por consulta.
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
