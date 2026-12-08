import type { VisibleField, VisibleDecision, RequestSummary, Access, AccessResult, RoleOnRequest, User } from '../../contract/src/index.ts';

// Las reglas de permisos. Viven solo acá: app no tiene este código, le pregunta a esta API.
export const WHAT_SEES: Readonly<Record<RoleOnRequest, readonly VisibleField[]>> = {
  requester: ['status', 'assignee', 'missing'],
  other_employee: [],
  legal_assignee: ['status', 'assignee', 'missing', 'content', 'attachments'],
  legal_other: ['status', 'assignee', 'missing'],
};

// 0) admin -> otro_empleado, para todo pedido (aunque su email figure entre los solicitantes)
// 1) legales y f.responsable === u.id -> legales_responsable (solo el responsable actual)
// 2) legales -> legales_otro
// 3) f.solicitantes incluye u.email (comparando en minúsculas), cualquier rol -> solicitante
// 4) si no -> otro_empleado
export function roleOn(u: User, f: RequestSummary): RoleOnRequest {
  if (u.role === 'admin') return 'other_employee';
  if (u.role === 'legal') return f.assignee === u.id ? 'legal_assignee' : 'legal_other';
  const email = u.email.toLowerCase();
  if (f.requesters.some((s) => s.toLowerCase() === email)) return 'requester';
  return 'other_employee';
}

// u o f undefined -> [] (404 indistinguible, niega por defecto). Si no, QUE_VE[rolSobre(u, f)].
export function visibleFields(u: User | undefined, f: RequestSummary | undefined): readonly VisibleField[] {
  if (u === undefined || f === undefined) return [];
  return WHAT_SEES[roleOn(u, f)];
}

// Una decisión por ficha con campos visibles, en el orden recibido. u undefined -> [].
export function decideVisible(u: User | undefined, summaries: readonly RequestSummary[]): readonly VisibleDecision[] {
  if (u === undefined) return [];
  const r: VisibleDecision[] = [];
  for (const f of summaries) {
    const role = roleOn(u, f);
    const fields = WHAT_SEES[role];
    if (fields.length > 0) r.push({ id: f.id, role, fields: [...fields] });
  }
  return r;
}

// adjunto: camposVisibles(u, f) incluye 'adjuntos' (solo el responsable actual).
// entrega: u es solicitante de f y f.estado === 'completado'. El admin ya es otro_empleado en rolSobre.
// u undefined -> 'denegado'.
export function canAccess(a: Access, u: User | undefined, f: RequestSummary): AccessResult {
  if (u === undefined) return 'denied';
  const ok = a === 'attachment' ? visibleFields(u, f).includes('attachments') : roleOn(u, f) === 'requester' && f.status === 'completed';
  return ok ? 'allowed' : 'denied';
}
